/**
 * The HUD's status row and worn kit (foundation P7d, Phase 6): over the
 * health, a chip for each status effect on the local soldier that its look
 * shows in the row (client/looks/status-looks.ts) — its icon in its colour, a
 * ring that empties as it runs out, the seconds left, bleeding's stacks —;
 * over the key strip, a chip for each piece of equipment worn — its icon, its
 * key, lit while it is on, night vision's battery under it (a veil: lit once
 * it has settled whole, its bar how far it has gathered).
 *
 * `statusChips` and `wornChips` are the pure half (tests), `StatusRow` and
 * `WornRow` their DOM; both write only what moved.
 */
import { lookOf, type IconId } from "../client/looks";
import { STATUS_VIEWBOX, statusLookOf } from "../client/looks/status-looks";
import { clamp01 } from "../core/math";
import { ICONS, WORLD_ICON } from "../client/looks";
import { ITEMS, STATUSES } from "../sim/content";
import { canSwitchOn } from "../sim/items/regen";
import { wornIn } from "../sim/items/toggle";
import { useReady } from "../sim/items/worn-use";
import { WORN_SLOTS } from "../sim/items/types";
import { el, safeCssColor, Writer } from "./dom";
import { NO_KEY_LABELS, relabelKeys, type KeyLabels } from "./key-labels";
import type { OwnSoldier } from "../sim/known";

/** A status as its chip shows it. */
export interface StatusChip {
  readonly id: string;
  readonly icon: IconId;
  readonly label: string;
  readonly color: string;
  /** Seconds until it is gone (its hold, then its fade). */
  readonly left: number;
  /** How much of it there is. */
  readonly amount: number;
  /** Its stacks, when it stacks as doses add up (bleeding: 1..3); 0 when it does not. */
  readonly stacks: number;
}

/** A status whose doses add up to a few (bleeding's three) shows its stacks; a rate (a heal over time's) does not. */
const STACK_LIMIT = 5;
/** A status with this long left (s) lasts until something ends it (a bag carried, cuffs): its chip counts nothing down. */
export const LASTING = 3600;

/** Seconds a status instance has left: its hold, then its amount fading at its decay (a decay of 0 ends it with the hold). */
export function statusLeft(id: string, amount: number, hold: number): number {
  const decay = STATUSES.find(id)?.decay ?? 0;
  return hold + (decay > 0 ? amount / decay : 0);
}

/** The chips of the statuses `s` carries that the row shows, in the order they began. */
export function statusChips(s: Pick<OwnSoldier, "status" | "alive">): StatusChip[] {
  const out: StatusChip[] = [];
  if (!s.alive) return out;
  for (const inst of s.status) {
    const look = statusLookOf(inst.id);
    if (!look?.hud || inst.amount <= 0.01) continue;
    const def = STATUSES.find(inst.id);
    const stacks = def && def.stack === "add" && def.maxAmount <= STACK_LIMIT ? Math.round(inst.amount) : 0;
    out.push({ id: inst.id, icon: look.icon, label: look.label, color: look.color, left: statusLeft(inst.id, inst.amount, inst.hold), amount: inst.amount, stacks });
  }
  return out;
}

/** A piece of equipment worn, as its chip shows it. */
export interface WornChip {
  /** Its worn slot (WORN_SLOTS' index: `Command.equip`) and the key that toggles it. */
  readonly slot: number;
  readonly key: string;
  readonly item: string;
  readonly icon: IconId | null;
  readonly label: string;
  readonly on: boolean;
  /** 0..1 of its battery (-1: it has none). */
  readonly battery: number;
  /** It cannot switch on now (a flat battery charging back). */
  readonly flat: boolean;
}

/**
 * The keys that work the worn slots (controls: KEY_BINDINGS' "mask", "nightVision" — the eyes' goggles, night vision or
 * thermal —, "armGear", and "flashlight" — the shoulder's lamp, whose light F switches), by slot.
 */
export const WORN_KEYS: readonly string[] = ["X", "N", "T", "F"];

/** The chips of what `s` wears, by slot. */
export function wornChips(s: Pick<OwnSoldier, "items"> & Partial<Pick<OwnSoldier, "veil" | "flashlight">>): WornChip[] {
  const out: WornChip[] = [];
  for (let slot = 0; slot < WORN_SLOTS.length; slot++) {
    const it = wornIn(s, slot);
    if (!it) continue;
    const def = ITEMS.get(it.def);
    const look = lookOf(it.def);
    const capacity = def.worn?.passive.battery;
    // Equipment that is used, not switched (an hourglass): lit while it is charged, flat while its charge comes back.
    const ready = def.worn?.use ? useReady(it, def) : null;
    // (appended) A veil (sim/veil.ts) is neither switched nor used: lit once it has settled whole, its bar how far it has gathered.
    const veil = def.worn?.passive.veil ? clamp01(s.veil ?? 0) : null;
    out.push({
      slot,
      key: WORN_KEYS[slot] ?? "",
      item: it.def,
      icon: look?.icon ?? null,
      label: look?.short ?? def.name,
      // (appended) A lamp (the flashlight) is lit while its light is on: F's switch, the soldier's (sim/lamp.ts).
      on: veil !== null ? veil >= 1 : def.worn?.lamp ? s.flashlight === true : (ready ?? it.on),
      battery: veil ?? (capacity === undefined ? -1 : clamp01(it.mag / capacity)),
      flat: veil !== null ? false : ready === null ? !it.on && !canSwitchOn(it, def) : !ready,
    });
  }
  return out;
}

/** A status icon (its square of the 64 × 20 frame), inline. */
function statusSvg(icon: IconId): string {
  const path = (ICONS.find(icon) ?? ICONS.get(WORLD_ICON)).path;
  return `<svg class="status-icon" viewBox="${STATUS_VIEWBOX}" aria-hidden="true" fill="currentColor" fill-rule="evenodd"><path d="${path}"/></svg>`;
}

interface ChipNode {
  node: HTMLElement;
  time: HTMLElement;
  count: HTMLElement;
  /** The most seconds it has had left since it began: the ring's full circle. */
  total: number;
}

/** The status row, over the health. */
export class StatusRow {
  readonly root: HTMLElement;
  private readonly w = new Writer();
  private readonly chips = new Map<string, ChipNode>();

  constructor(mount: HTMLElement) {
    this.root = el("div", "hud-statuses");
    this.root.dataset.ui = "statuses";
    this.root.setAttribute("aria-label", "Status effects");
    mount.prepend(this.root);
  }

  render(list: readonly StatusChip[]): void {
    for (const [id, c] of this.chips) {
      if (list.some((s) => s.id === id)) continue;
      c.node.remove();
      this.chips.delete(id);
    }
    for (const s of list) {
      let c = this.chips.get(s.id);
      if (!c) {
        const node = el("span", "status");
        node.dataset.status = s.id;
        node.title = s.label;
        const safeColor = safeCssColor(s.color);
        if (safeColor) node.style.setProperty("--c", safeColor);
        node.innerHTML = statusSvg(s.icon);
        const count = el("span", "status-count");
        const time = el("span", "status-time");
        node.append(count, time);
        this.root.append(node);
        c = { node, time, count, total: 0 };
        this.chips.set(s.id, c);
      }
      c.total = Math.max(c.total, s.left);
      this.w.prop(c.node, "--left", clamp01(s.left / Math.max(c.total, 1e-3)).toFixed(3));
      this.w.text(c.time, s.left >= LASTING ? "" : s.left >= 10 ? s.left.toFixed(0) : s.left.toFixed(1));
      this.w.text(c.count, s.stacks > 1 ? `×${s.stacks}` : "");
    }
  }
}

/** The worn kit, over the key strip. */
export class WornRow {
  readonly root: HTMLElement;
  private readonly w = new Writer();
  private readonly chips = new Map<number, { node: HTMLElement; item: string }>();
  /** What the bindings print instead of a key's own label (ui/key-labels.ts): a chip's key cap goes through it. */
  keys: KeyLabels = NO_KEY_LABELS;

  constructor(mount: HTMLElement) {
    this.root = el("div", "hud-worn");
    this.root.dataset.ui = "worn";
    this.root.setAttribute("aria-label", "Equipment worn");
    mount.prepend(this.root);
  }

  render(list: readonly WornChip[]): void {
    for (const [slot, c] of this.chips) {
      if (list.some((x) => x.slot === slot && x.item === c.item)) continue;
      c.node.remove();
      this.chips.delete(slot);
    }
    for (const x of list) {
      let c = this.chips.get(x.slot);
      if (!c) {
        const node = el("span", "worn");
        node.dataset.slot = String(x.slot);
        node.dataset.item = x.item;
        node.innerHTML = x.icon ? statusSvg(x.icon).replace(STATUS_VIEWBOX, "8 0 48 20").replace("status-icon", "worn-icon") : "";
        node.append(el("span", "worn-label", x.label));
        if (x.key) node.append(el("kbd", "", x.key));
        if (x.battery >= 0) node.append(el("i", "worn-battery"));
        relabelKeys(node, this.keys);
        this.root.append(node);
        c = { node, item: x.item };
        this.chips.set(x.slot, c);
      }
      c.node.classList.toggle("is-on", x.on);
      c.node.classList.toggle("is-flat", x.flat);
      if (x.battery >= 0) this.w.prop(c.node, "--battery", x.battery.toFixed(3));
    }
  }
}
