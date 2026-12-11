/**
 * Things pinned to the world: name tags over soldiers (their teams' colours,
 * the team looks'; friends where the eye sees them, and nobody else — `tagOver`; fading with their body in smoke; a
 * white star while flashed) and the
 * floating damage numbers of the local player's hits (settings.damageNumbers). DOM pools positioned with
 * transforms from Camera.worldToScreen every frame. A flashbang's whiteout on
 * the local player fades them all as it whites out the world (`glareFade`):
 * a blinded player reads no names off the white.
 */
import type { Point } from "../client/camera";
import { SIM_VITALS, type VitalsView } from "../client/shown-vitals";
import { blindness } from "../sim/damage/status";
import { MAX_HP } from "../sim/types";
import { el, safeCssColor } from "./dom";
import { NUMBER_LIFE, type DamageNumber } from "./ui-events";
import type { KnownSoldier } from "../sim/known";

/**
 * Does a name and a health bar stand over a body? Over a friend's where the eye sees it (`seen`: the eye sees the body
 * now) — with its body: the fog of war shows no ally the player's own eyes do not see (the owner, 2026-10-06), and the
 * radar still shows where friends are. Never over the player's own, and never over an enemy's (the owner, 2026-10-02:
 * "why would i see enemies tag or health at all ?") — a name over an enemy gives it away in the dark and behind
 * cover's edge, and its bar tells what no eye can see. `foes`: enemies in sight are tagged too — the sandbox's debug
 * view for trying weapons, or a watcher with no side of its own.
 */
export const tagOver = (o: { readonly own: boolean; readonly friend: boolean; readonly foes: boolean; readonly seen: () => boolean }): boolean =>
  !o.own && (o.friend || o.foes) && o.seen();

/** Darkness thresholds for dimming enemy name tags: hidden at or below `hide`, full at or above `full`. */
export const TAG_LIGHT = { hide: 0.12, full: 0.85 } as const;

/**
 * How plainly a soldier's floating name tag shows in the dark (0..1):
 * - Friends (and own) stay comfortably readable (1) regardless of darkness.
 * - Viewers seeing in the dark or heat (night vision / thermal) read tags at full (1).
 * - Lit enemies (`s.lit`) show at full (1); unlit enemies in dim/pitch-black areas fade with their `exposure`
 *   (and the night's `gloom`), disappearing completely in pitch black so a glowing label never betrays a hidden foe.
 */
export function tagLightFade(o: {
  readonly friend: boolean;
  readonly lit: boolean;
  readonly exposure: number;
  readonly gloom: number;
  readonly nightSight?: boolean;
}): number {
  if (o.friend || o.nightSight || o.lit) return 1;
  const exp = Math.min(1, Math.max(0, o.exposure));
  const gloom = Math.min(1, Math.max(0, o.gloom));
  const light = Math.min(exp, 1 - gloom * (1 - exp));
  if (light <= TAG_LIGHT.hide) return 0;
  if (light >= TAG_LIGHT.full) return 1;
  return (light - TAG_LIGHT.hide) / (TAG_LIGHT.full - TAG_LIGHT.hide);
}

/**
 * Where a tag sits: just north ("up the screen": the camera looks straight
 * down) of whichever reaches further up the screen, the soldier's team ring
 * on the floor or the drawn body at head height. The body leans away from
 * the centre of the screen with height, so near the top of the screen the
 * head is the higher, near the bottom the ring; a fixed offset from one point
 * (as before) covered the ring and chest of soldiers low on the screen.
 */
/** The team ring's radius on the floor (render/glsl/entity-soldier-shadow.ts RING_RADIUS, m). */
const RING_RADIUS = 0.52;
/** How far north of its centre a drawn body reaches at head height (m; rig/space.ts draws bodies 1.18× broad). */
const BODY_NORTH = 0.36;
/** Head height of a drawn body (m; 1.06× life size). */
const BODY_TOP = 1.8;
/** Clear floor between the tag and the ring or head (m). */
const TAG_GAP = 0.14;
/** Damage numbers start just over the target's tag (the CSS lifts them by the tag's height) and rise (CSS px). */
const NUMBER_RISE = 26;
/** Sideways offsets taken in turn, so numbers from a burst fan out instead of stacking. */
const NUMBER_SPREAD = [0, 30, -30, 56, -56] as const;

/**
 * How much of what the HUD pins to the world shows through the local
 * player's whiteout (`blindness`, the `blinded` status: sim/damage/status.ts):
 * all of it clear, none of it fully white, partly through a partial flash.
 */
export const glareFade = (blind: number): number => 1 - Math.min(1, Math.max(0, blind));

export interface Projector {
  /** CSS px of a world point at height z, or null when it is off screen. */
  toScreen(x: number, y: number, z: number): Point | null;
}

/** The screen point a name tag (or a damage number) stands on for a body at (x, y): its bottom centre, CSS px. */
export function tagAnchor(proj: Projector, x: number, y: number): Point | null {
  const head = proj.toScreen(x, y - BODY_NORTH - TAG_GAP, BODY_TOP);
  const ring = proj.toScreen(x, y - RING_RADIUS - TAG_GAP, 0);
  if (!head || !ring) return head ?? ring;
  return { x: head.x, y: Math.min(head.y, ring.y) };
}

interface Tag {
  node: HTMLElement;
  name: HTMLElement;
  bar: HTMLElement;
  text: string;
  /** Its team's colour as last written (null: none written yet). */
  color: string | null;
  /** The flash blindness last shown (feedback round: a flashed soldier's tag glints white). */
  blind: number;
  /** The opacity last written (smoke track: an enemy's tag fades with its body in smoke). */
  opacity: number;
}

/** Tags fainter than this are taken down; opacity changes smaller than OPACITY_STEP are not written. */
const OPACITY_SHOWN = 0.01;
const OPACITY_STEP = 0.02;

/** Below this blindness a tag shows no flash; changes smaller than FLASH_STEP are not written. */
const FLASH_SHOWN = 0.05;
const FLASH_STEP = 0.03;

/**
 * A flashed soldier's tag (feedback round: so the player sees a flash
 * worked): a white star by the name and a white glow on its pill, fading
 * with the whiteout (the `blinded` status: sim/damage/status.ts `blindness`).
 */
function flashTag(tag: Tag, blind: number): void {
  const b = blind < FLASH_SHOWN ? 0 : Math.min(1, blind);
  if (Math.abs(b - tag.blind) < FLASH_STEP && (b === 0) === (tag.blind === 0)) return;
  tag.blind = b;
  tag.node.classList.toggle("is-flashed", b > 0);
  tag.node.style.setProperty("--blind", b.toFixed(2));
}

export class Floaters {
  readonly root: HTMLElement;
  private readonly tags = new Map<number, Tag>();
  private readonly numbers = new Map<DamageNumber, { node: HTMLElement; dx: number }>();
  private spread = 0;

  constructor(mount: HTMLElement) {
    this.root = el("div", "floaters");
    this.root.setAttribute("aria-hidden", "true");
    mount.append(this.root);
  }

  /**
   * Name tags for `soldiers` at their interpolated positions (`pose(s)`), skipping hidden ones and those riding inside
   * a hull; health and life as shown (`vitals`: a blow counts when its tracer lands); each in its team's colour
   * (`color`: the look's).
   */
  renderTags(
    soldiers: readonly KnownSoldier[],
    show: (s: KnownSoldier) => boolean,
    pose: (s: KnownSoldier) => Point,
    proj: Projector,
    opacity: (s: KnownSoldier, at: Point) => number = () => 1,
    vitals: VitalsView = SIM_VITALS,
    color: (s: KnownSoldier) => string | null = () => null,
  ): void {
    const seen = new Set<number>();
    for (const s of soldiers) {
      // Riding inside a hull (a vehicle's driver or passengers: `Soldier.hidden`), no tag over it.
      if (!vitals.alive(s) || s.hidden || !show(s)) continue;
      const p = pose(s);
      const o = opacity(s, p);
      if (o < OPACITY_SHOWN) continue;
      const at = tagAnchor(proj, p.x, p.y);
      if (!at) continue;
      seen.add(s.id);
      const tag = this.tagFor(s, color(s));
      if (Math.abs(o - tag.opacity) >= OPACITY_STEP || (o === 1) !== (tag.opacity === 1)) {
        tag.opacity = o;
        tag.node.style.opacity = o === 1 ? "" : o.toFixed(2);
      }
      tag.node.style.transform = `translate3d(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px, 0)`;
      tag.bar.style.setProperty("--fill", Math.max(0, Math.min(1, vitals.hp(s) / MAX_HP)).toFixed(2));
      flashTag(tag, blindness(s));
    }
    for (const [id, tag] of this.tags) {
      if (seen.has(id)) continue;
      tag.node.remove();
      this.tags.delete(id);
    }
  }

  /**
   * Damage numbers over the local player's hits; `shows(n)` false hides one (behind the scope's black), `fade` dims
   * them all (the whiteout: `glareFade`).
   */
  renderNumbers(list: readonly DamageNumber[], enabled: boolean, proj: Projector, shows: (n: DamageNumber) => boolean = () => true, fade = 1): void {
    for (const [n, entry] of this.numbers) {
      if (enabled && list.includes(n)) continue;
      entry.node.remove();
      this.numbers.delete(n);
    }
    if (!enabled) return;
    for (const n of list) {
      const at = tagAnchor(proj, n.x, n.y);
      let entry = this.numbers.get(n);
      if (!entry) {
        entry = { node: el("span", "dmg"), dx: NUMBER_SPREAD[this.spread++ % NUMBER_SPREAD.length]! };
        this.numbers.set(n, entry);
        this.root.append(entry.node);
      }
      const node = entry.node;
      if (!at || !shows(n)) {
        node.style.opacity = "0";
        continue;
      }
      const t = n.age / NUMBER_LIFE;
      const text = String(Math.round(n.amount));
      if (node.textContent !== text) node.textContent = text;
      node.classList.toggle("is-kill", n.kill);
      node.classList.toggle("is-solid", n.solid && !n.kill);
      node.classList.toggle("is-big", n.amount >= 60);
      const rise = NUMBER_RISE * (1 - (1 - t) * (1 - t));
      node.style.transform = `translate3d(${(at.x + entry.dx).toFixed(1)}px, ${(at.y - rise).toFixed(1)}px, 0) scale(${(1.25 - 0.25 * Math.min(1, t * 5)).toFixed(3)})`;
      node.style.opacity = ((t < 0.7 ? 1 : Math.max(0, (1 - t) / 0.3)) * fade).toFixed(2);
    }
  }

  clear(): void {
    for (const tag of this.tags.values()) tag.node.remove();
    this.tags.clear();
    for (const e of this.numbers.values()) e.node.remove();
    this.numbers.clear();
  }

  private tagFor(s: KnownSoldier, color: string | null): Tag {
    let tag = this.tags.get(s.id);
    if (!tag) {
      const node = el("div", "nametag");
      const name = el("span", "nametag-name");
      const bar = el("span", "nametag-bar");
      node.append(name, bar);
      this.root.append(node);
      node.dataset.id = String(s.id);
      tag = { node, name, bar, text: "", color: null, blind: 0, opacity: 1 };
      this.tags.set(s.id, tag);
    }
    if (tag.text !== s.name) {
      tag.text = s.name;
      tag.name.textContent = s.name;
    }
    const safeColor = safeCssColor(color);
    if (safeColor !== null && tag.color !== safeColor) {
      tag.color = safeColor;
      tag.node.style.setProperty("--team", safeColor);
    }
    return tag;
  }
}
