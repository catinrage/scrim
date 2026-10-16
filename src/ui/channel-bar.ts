/**
 * The channel bar (foundation P7d): the one progress dial every channelled
 * action shows — a bandage wrapped, a medkit opened, an ammo box or a mine
 * put down, a gas mask pulled on, later a bomb defused. It reads the sim's
 * generic channel, `Soldier.busy` (sim/items/channel.ts: what started it, the
 * item, seconds left of how many), so a new channelled action needs nothing
 * here: its look may name it (`ItemLook.channel`: "Bandaging"; a worn
 * toggle's `off` while the thing is on; a toggle into a mode, the mode's look's
 * `channel`: "Removing suppressor"), else it is "Using …", "Placing …" or the
 * item's name, by what started it.
 *
 * Under the local soldier, in the HUD's language: an amber ring filling round
 * the item's icon, the action's name under it in wide-tracked capitals, the
 * seconds left. Done, the ring flares and fades; broken short (the `busy`
 * event's `reason`: let go, a run, a blow), it goes red — "Interrupted",
 * "Moved", "Hit" — and fades. `channelOf` is the pure half (tests), the
 * class its DOM.
 */
import { lookOf, type IconId } from "../client/looks";
import { clamp01 } from "../core/math";
import type { SimEventMap } from "../sim/events";
import { ITEMS } from "../sim/content";
import { restrainOf, SEIZED } from "../sim/items/restrain";
import { TICK_DT } from "../sim/types";
import { fromHtml, part, Writer } from "./dom";
import { glyphSvg } from "./glyphs";
import type { OwnSoldier } from "../sim/known";

/** What the dial shows of a channel under way. */
export interface ChannelModel {
  /** What started it (the action's kind: "consume", "deploy", "toggle" …) and the item it is on. */
  readonly what: string;
  readonly item: string;
  readonly label: string;
  /** The item's icon (null: it has no look). */
  readonly icon: IconId | null;
  /** 0..1 done. */
  readonly progress: number;
  /** Seconds left. */
  readonly left: number;
}

/** How a channel is named when its item's look does not say, by what started it (then the item's name). */
const VERBS: Readonly<Record<string, string>> = { consume: "Using ", deploy: "Placing " };

/**
 * A held E (sim/world/interact.ts: a channel on an entity, with a tool or bare hands), by what it is — a lock picked
 * (sim/doors/door.ts), a fuse box's power cut or restored, a switch that takes time (sim/lamps/switch.ts).
 */
export const HELD_LABELS: Readonly<Record<string, string>> = {
  "pick-lock": "Picking the lock",
  // Cuffs taken off a friend (sim/heist/cuffs.ts), with keys or a lockpick.
  uncuff: "Uncuffing",
  "power-off": "Cutting the power",
  "power-on": "Restoring the power",
  "switch-off": "Switching off",
  "switch-on": "Switching on",
  // Strike's bomb (sim/strike/bomb.ts), defused where it stands. (Its plant is the item's channel: its look names it.)
  "defuse-bomb": "Defusing the bomb",
  // Work on a building (sim/build/labour.ts): with a wrench's Fire, or a held E.
  build: "Building",
  repair: "Repairing",
  dismantle: "Dismantling",
  fit: "Fitting",
};

/** A wind-up's channel (sim/items/melee.ts: started by a melee action). */
const WINDUP = "melee";
/** A channel no longer than this (s) is a flick of the hands — a riot shield swung aside —, not something to wait on. */
export const FLICK = 0.35;

/** What the dial says of a broken channel, by the `busy` event's reason. */
export const BREAK_LABELS: Readonly<Record<string, string>> = { released: "Interrupted", moved: "Moved — hold still", hurt: "Hit — interrupted", slipped: "They got away" };

/**
 * The channel's name: a toggle into a mode, the mode's look's (the next mode: a toggle steps to it); its item's
 * look's, the look's `off` when it takes worn equipment off; else a verb and the name.
 */
export function channelLabel(s: Pick<OwnSoldier, "items">, what: string, item: string, ref: number): string {
  const held = HELD_LABELS[what];
  if (held) return held;
  if (what === "toggle") {
    const modes = ITEMS.find(item)?.modes;
    const now = s.items.find((it) => it.uid === ref)?.mode;
    const into = modes && now !== undefined ? modes[(now + 1) % modes.length] : undefined;
    const named = into ? lookOf(item)?.modes?.find((m) => m.mode === into.id)?.channel : undefined;
    if (named) return named;
  }
  const look = lookOf(item)?.channel;
  if (look) {
    const on = what === "toggle" && s.items.find((it) => it.uid === ref)?.on === true;
    return on && look.off ? look.off : look.label;
  }
  return `${VERBS[what] ?? ""}${ITEMS.find(item)?.name ?? item}`;
}

/**
 * The channel `s` has under way, as the frame shows it (`alpha`: the frame's
 * interpolation from the tick before the sim's state, 0, to it, 1 — the dial
 * fills smoothly between ticks); null when its hands are free.
 */
export function channelOf(s: OwnSoldier, alpha = 1): ChannelModel | null {
  const b = s.busy;
  // Its hands free, someone else's may be at it: cuffs going on (the `seized` status) — it sees it coming.
  if (!b && s.alive) return seizedOf(s);
  // A blade's wind-up (a machete's chop, Phase 4) is a swing, not something to wait on, nor is a flick (a shield swung
  // round: the mode callout says where it went): the dial stays out of them.
  if (!b || !s.alive || b.what === WINDUP || b.total <= FLICK) return null;
  const left = Math.min(b.total, b.left + (1 - clamp01(alpha)) * TICK_DT);
  return {
    what: b.what,
    item: b.item,
    label: channelLabel(s, b.what, b.item, b.ref),
    icon: lookOf(b.item)?.icon ?? null,
    progress: b.total > 0 ? clamp01(1 - left / b.total) : 1,
    left,
  };
}

/** What the dial says while cuffs go on the one it is under (sim/items/restrain.ts: `seized`). */
export const SEIZED_LABEL = "Being cuffed";

/**
 * Cuffs going on `s` (it bears `seized`: its amount how far the hands have got, its source the restraint): the dial
 * fills as theirs does, so it can turn round or run while there is time. Null: nobody is at it.
 */
export function seizedOf(s: Pick<OwnSoldier, "status">): ChannelModel | null {
  const inst = s.status.find((st) => st.id === SEIZED);
  if (!inst || inst.amount <= 0) return null;
  const def = ITEMS.find(inst.source);
  const time = (def && restrainOf(def)?.time) ?? 0;
  const progress = clamp01(inst.amount);
  return { what: SEIZED, item: inst.source, label: SEIZED_LABEL, icon: lookOf(inst.source)?.icon ?? null, progress, left: time * (1 - progress) };
}

/** How long a finished or broken channel stays on the dial as it fades (s, real time). */
export const DONE_HOLD = 0.55;
export const BROKEN_HOLD = 0.95;

const RING = 2 * Math.PI * 44;

const MARKUP = /* html */ `
<section class="channel" data-ui="channel" aria-live="polite">
  <div class="channel-dial">
    <svg viewBox="0 0 100 100" aria-hidden="true"><circle class="channel-track" cx="50" cy="50" r="44"/><circle class="channel-fill" data-ui="channel-ring" cx="50" cy="50" r="44" stroke-dasharray="${RING.toFixed(2)}" stroke-dashoffset="${RING.toFixed(2)}"/></svg>
    <span class="channel-glyph" data-ui="channel-glyph"></span>
  </div>
  <p class="channel-label" data-ui="channel-label"></p>
  <p class="channel-time" data-ui="channel-time"></p>
</section>`;

type Phase = "idle" | "running" | "done" | "broken";

/** Subscribe to one sim event type (the sim's `events.on`). */
type On = <K extends "busy">(type: K, fn: (e: SimEventMap[K]) => void) => () => void;

export class ChannelBar {
  readonly root: HTMLElement;
  private readonly w = new Writer();
  private readonly p: Record<string, HTMLElement> = {};
  private phase: Phase = "idle";
  /** Real seconds the done or broken dial has shown. */
  private fade = 0;
  private glyphFor: string | null = "";
  private readonly off: () => void;

  constructor(
    mount: HTMLElement,
    on: On,
    private readonly localId: () => number,
  ) {
    this.root = fromHtml(MARKUP);
    mount.append(this.root);
    for (const name of ["channel-ring", "channel-glyph", "channel-label", "channel-time"]) this.p[name] = part(this.root, name);
    this.off = on("busy", (e) => this.onBusy(e));
  }

  /** Age a finished or broken dial by `dt` real seconds (every frame, drawn or not: GameUi.update). */
  update(dt: number): void {
    if (this.phase !== "done" && this.phase !== "broken") return;
    this.fade += dt;
    if (this.fade >= (this.phase === "done" ? DONE_HOLD : BROKEN_HOLD)) this.phase = "idle";
  }

  /** The dial for the local soldier `me` this frame (`alpha`: the frame's share of the next tick). */
  render(me: OwnSoldier | undefined, alpha: number): void {
    const m = me ? channelOf(me, alpha) : null;
    if (m) {
      this.phase = "running";
      this.fade = 0;
      this.show(m.label, m.icon, m.progress, `${m.left.toFixed(1)}`);
    } else if (this.phase === "running") {
      this.phase = "idle";
    }
    // (Through the writer: an attribute set to what it already says is still a write, and a restyle.)
    this.w.data(this.root, "phase", this.phase);
    this.w.prop(this.root, "--fade", clamp01(this.fade / (this.phase === "done" ? DONE_HOLD : BROKEN_HOLD)).toFixed(3));
  }

  dispose(): void {
    this.off();
    this.root.remove();
  }

  /** The local soldier's channel ended: it flares (done) or goes red with why (broken short). */
  private onBusy(e: SimEventMap["busy"]): void {
    if (e.soldierId !== this.localId() || e.state === "start" || e.what === WINDUP) return;
    this.fade = 0;
    if (e.state === "done") {
      this.phase = "done";
      this.w.prop(this.p["channel-ring"]!, "stroke-dashoffset", "0");
      this.w.text(this.p["channel-time"]!, "");
      return;
    }
    this.phase = "broken";
    this.w.text(this.p["channel-label"]!, BREAK_LABELS[e.reason ?? "released"] ?? BREAK_LABELS.released!);
    this.w.text(this.p["channel-time"]!, "");
  }

  private show(label: string, icon: IconId | null, progress: number, time: string): void {
    this.w.text(this.p["channel-label"]!, label);
    this.w.text(this.p["channel-time"]!, time);
    this.w.prop(this.p["channel-ring"]!, "stroke-dashoffset", (RING * (1 - progress)).toFixed(2));
    if (this.glyphFor !== icon) {
      this.glyphFor = icon;
      this.p["channel-glyph"]!.innerHTML = icon ? glyphSvg(icon, "channel-icon") : "";
    }
  }
}
