/**
 * What Strike's bots do with their hands and feet for the bomb (docs/plan M6.6), as a player does it — through the
 * command, never by writing the state: walk somewhere, hold a spot watching a way, take the bomb in hand and hold Fire
 * through the plant (a fresh press once it is drawn; let go and pressed again after a break), hold E on the bomb
 * through the defuse (stepped onto it first, so E acts on the bomb and nothing nearer its hand), run out of the
 * blast. Each is an `Intent` the soldier brain makes a command of (sim/bots.ts).
 */
import { angleDiff, type Vec2 } from "../../core/math";
import * as smath from "../../core/smath";
import { navigate } from "../bot-nav";
import type { BotBrain } from "../bot-brain";
import type { BotDifficultyDef } from "../bot-difficulty";
import type { Intent } from "../bots";
import { BUTTON, hasButton } from "../command";
import type { SimContext } from "../context";
import { ITEMS } from "../content";
import { deployBlocked } from "../items/deploy";
import { tilesClear } from "../los";
import type { Soldier } from "../state";
import { bombDef } from "./bomb-read";
import { DEFUSE_BOMB, type BombEntity } from "./bomb-types";
import { escapeFrom } from "./bot-field";
import type { Spot } from "./bot-spots";
import { STRIKE_BOTS, type StrikeMind } from "./bot-types";

const ZERO: Vec2 = { x: 0, y: 0 };

/** A press: the button down this tick only if it was up last tick. */
export const edge = (s: Readonly<Soldier>, bit: number): number => (hasButton(s.buttons, bit) ? 0 : bit);

/** Standing still, aimed at `aim`, pressing `buttons`; `item`, held (-1: the weapon its brain chooses). */
export const still = (aim: number, buttons = 0, item = -1): Intent => ({ move: ZERO, aim, aimDist: 4, fire: false, exact: aim, tolerance: 0, buttons, ...(item >= 0 ? { item } : {}) });

/** Holding where it stands (its spot now), watching `face`. */
export function standHere(s: Readonly<Soldier>, m: StrikeMind, face: number): Intent {
  m.x = s.x;
  m.y = s.y;
  m.face = face;
  return still(face);
}

/** Its speed (m/s). */
export const speedOf = (s: Readonly<Soldier>): number => smath.hypot(s.vx, s.vy);

/** On its way to (x, y): where it walks, looking where it goes — round the corner ahead, if its difficulty checks corners. */
export interface Going {
  readonly intent: Intent;
  readonly arrived: boolean;
  readonly failed: boolean;
}

export function goTo(ctx: SimContext, s: Soldier, b: BotBrain, d: BotDifficultyDef, x: number, y: number): Going {
  const nav = navigate(ctx, s, b, x, y);
  if (nav.arrived || nav.failed) return { intent: still(s.aim), arrived: nav.arrived, failed: nav.failed };
  const next = d.checkCorners ? b.path[b.pathIndex + 1] : undefined;
  const aim = next ? smath.atan2(next.y - s.y, next.x - s.x) : smath.atan2(nav.my, nav.mx);
  return { intent: { move: { x: nav.mx, y: nav.my }, aim, aimDist: 4, fire: false, exact: s.aim, tolerance: 0, buttons: 0 }, arrived: false, failed: false };
}

/** Within this of its spot (m) it holds there; pushed farther off, it walks back. */
const SLACK = 0.9;

/**
 * Holding `spot`: it walks there, then stands watching the way it faces, its aim sweeping a little either side. A
 * spot it cannot get to is given up (`m.skip`: the next is tried).
 */
export function hold(ctx: SimContext, s: Soldier, b: BotBrain, m: StrikeMind, d: BotDifficultyDef, spot: Spot): Intent {
  m.x = spot.x;
  m.y = spot.y;
  m.face = spot.face;
  if (smath.hypot(spot.x - s.x, spot.y - s.y) > SLACK) {
    const go = goTo(ctx, s, b, d, spot.x, spot.y);
    if (go.failed) m.skip++;
    if (!go.arrived) return go.intent;
  }
  return still(spot.face + STRIKE_BOTS.sweep * smath.sin(ctx.state.time * STRIKE_BOTS.sway + s.id * 1.3));
}

/**
 * The plant, with the bomb (`uid`) as the item: taken in hand, the draw waited out, standing still and aimed at
 * `aim`, then Fire pressed afresh and held while it runs. False in `ok`: the spot ahead will not take it (the caller
 * tries elsewhere).
 */
export function plant(ctx: SimContext, s: Soldier, uid: number, aim: number): { intent: Intent; ok: boolean } {
  if (s.busy?.what === "deploy" && s.busy.ref === uid) return { intent: still(s.aim, BUTTON.Fire, uid), ok: true };
  if (s.hand !== uid || s.drawTimer > 0 || speedOf(s) > STRIKE_BOTS.still || Math.abs(angleDiff(s.aim, aim)) > STRIKE_BOTS.aimed) return { intent: still(aim, 0, uid), ok: true };
  const it = s.items.find((x) => x.uid === uid);
  const action = it ? ITEMS.get(it.def).fire : undefined;
  if (action?.kind === "deploy" && deployBlocked(ctx, s, action) !== null) return { intent: still(aim, 0, uid), ok: false };
  return { intent: still(aim, edge(s, BUTTON.Fire), uid), ok: true };
}

/**
 * The defuse of `bomb`: to it, onto it at a walk for the last of the way (E acts on what is nearest the hand: the bomb
 * underfoot, never a gun lying by it), standing still, then E pressed afresh and held while it runs.
 */
export function defuse(ctx: SimContext, s: Soldier, b: BotBrain, d: BotDifficultyDef, bomb: Readonly<BombEntity>): Intent {
  const dx = bomb.x - s.x;
  const dy = bomb.y - s.y;
  const dist = smath.hypot(dx, dy);
  const aim = dist > 0.05 ? smath.atan2(dy, dx) : s.aim;
  if (s.busy?.what === DEFUSE_BOMB) return still(s.aim, BUTTON.Use);
  if (dist > STRIKE_BOTS.approach || !tilesClear(ctx.map, s.x, s.y, bomb.x, bomb.y)) return goTo(ctx, s, b, d, bomb.x, bomb.y).intent;
  if (dist > STRIKE_BOTS.onBomb) return { move: { x: dx / dist, y: dy / dist }, aim, aimDist: 2, fire: false, exact: aim, tolerance: 0, buttons: BUTTON.Walk };
  if (speedOf(s) > STRIKE_BOTS.still) return still(aim);
  return still(aim, edge(s, BUTTON.Use));
}

/** Holding on to a plant or a defuse under way: Fire or E kept down, standing still. */
export function keepAt(s: Readonly<Soldier>, button: number, item = -1): Intent {
  return still(s.aim, button, item);
}

/**
 * The fuse of `bomb` is short: it runs out of the blast — to the nearest place by the way there as far from the bomb
 * as its radius and a margin (worked out once: `m.fleeX`) — and waits there facing it.
 */
export function flee(ctx: SimContext, s: Soldier, b: BotBrain, m: StrikeMind, d: BotDifficultyDef, bomb: Readonly<BombEntity>): Intent {
  if (m.fleeX < 0) escapeOf(ctx, s, m, bomb);
  const face = smath.atan2(bomb.y - s.y, bomb.x - s.x);
  m.x = m.fleeX;
  m.y = m.fleeY;
  m.face = face;
  if (m.fleeX < 0) {
    // Nowhere found: straight away from it.
    const len = Math.max(1e-6, smath.hypot(s.x - bomb.x, s.y - bomb.y));
    return { move: { x: (s.x - bomb.x) / len, y: (s.y - bomb.y) / len }, aim: face, aimDist: 4, fire: false, exact: face, tolerance: 0, buttons: 0 };
  }
  const go = goTo(ctx, s, b, d, m.fleeX, m.fleeY);
  if (go.failed) m.fleeX = -1;
  return go.arrived ? still(face) : go.intent;
}

/** Where `s` would run out of `bomb`'s blast (into `m.fleeX`, `m.fleeY`; -1: nowhere). */
function escapeOf(ctx: SimContext, s: Soldier, m: StrikeMind, bomb: Readonly<BombEntity>): void {
  const out = escapeFrom(ctx.map, s.x, s.y, bomb.x, bomb.y, bombDef(bomb).blast.radius + STRIKE_BOTS.fleeExtra);
  m.fleeX = out?.x ?? -1;
  m.fleeY = out?.y ?? -1;
}

/** What the blast asks of `s` now (BLAST): nothing yet, to run, or (out of its reach, the fuse short) to stay out. */
export const BLAST = { None: 0, Run: 1, Out: 2 } as const;

/**
 * What the blast of `bomb` asks of `s` (see BLAST): to run once the fuse has less left than the way out takes and a
 * margin (the way out is worked out once the fuse is short: `fleeThink`); out of its reach by then, to stay out.
 */
export function blastCall(ctx: SimContext, s: Soldier, m: StrikeMind, bomb: Readonly<BombEntity>): number {
  const left = bomb.until - ctx.state.time;
  if (left > STRIKE_BOTS.fleeThink) return BLAST.None;
  const radius = bombDef(bomb).blast.radius + STRIKE_BOTS.fleeExtra;
  if (smath.hypot(s.x - bomb.x, s.y - bomb.y) >= radius) return BLAST.Out;
  if (m.fleeX < 0) escapeOf(ctx, s, m, bomb);
  const way = m.fleeX < 0 ? radius : smath.hypot(m.fleeX - s.x, m.fleeY - s.y) * STRIKE_BOTS.detour;
  return left < way / STRIKE_BOTS.run + STRIKE_BOTS.fleeMargin ? BLAST.Run : BLAST.None;
}

/** Seconds `s` takes to get to (x, y), reckoned (the straight line, a little longer, at a run). */
export const timeTo = (s: Readonly<Soldier>, x: number, y: number): number => (smath.hypot(x - s.x, y - s.y) * STRIKE_BOTS.detour) / STRIKE_BOTS.run;
