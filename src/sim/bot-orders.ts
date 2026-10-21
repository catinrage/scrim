/**
 * Bots answer a player's pings (sim/pings.ts; what a kind asks is its PINGS `bots`): "Go here" sends the nearest bots
 * of the pinger's side there to wait a while, "Need help" brings the nearest from further off, "Enemy here" and "Enemy
 * spotted" send them to check it — they pre-aim the spot, look round it, and follow the ping while it rides the enemy —
 * and "Defend here" has them hold it, sweeping their aim outward (on from the pinger to the spot). An enemy in sight
 * comes first (they fight, then carry on while the order lasts); a bot at a gun or in a vehicle stays put.
 *
 * The order lives in the brain (`BotBrain.order`), so a server runs it as the sandbox does; nothing random. Without an
 * order a bot thinks exactly as before (sim/bots.ts).
 */
import * as smath from "../core/smath";
import { navigate, setGoal } from "./bot-nav";
import type { Intent } from "./bots";
import type { SimContext } from "./context";
import type { PingOrderDef, TeamPing } from "./ping-types";
import type { BotBrain, SimState, Soldier } from "./state";
import { friendly } from "./teams/teams";
import { TICK_DT } from "./types";
import type { KnownSoldier } from "./known";

/** A bot's order (plain data, in its brain). */
export interface BotOrder {
  /** The ping it answers (its id): while that rides an enemy, the spot follows it. */
  ping: number;
  /** What it does (PingOrderDef `order`): "go", "check" or "hold". */
  what: string;
  /** The spot (m), and this bot's place off it (those sent together do not crowd one point). */
  x: number;
  y: number;
  ox: number;
  oy: number;
  /** Which way it watches once there (rad): on from the pinger to the spot. */
  face: number;
  /** Seconds before it gives the order up, and seconds it stays once there. */
  left: number;
  stay: number;
  /** It got there. */
  there: boolean;
  /** Script-issued formation: follow this friendly body, with a bounded combat leash. Server brain data. */
  follow?: number;
  leash?: number;
}

export const ORDER = {
  /** Metres between the places of bots sent together, round the spot. */
  spread: 1.4,
  /** Once there, pushed farther than this (m) from its place it walks back. */
  slack: 2,
  /** Checking: it turns to look round (rad/s), and pre-aims the spot within `preAim` m of it. */
  lookRate: 2.5,
  preAim: 12,
  /** Holding: how far either side of its watch it sweeps (rad), and how fast it sways (rad/s). */
  sweep: 0.6,
  sway: 0.7,
} as const;

/**
 * Ping `p` asks the bots of `pinger`'s side to `def.order`: the nearest `def.count` living bots on foot within
 * `def.reach` m of the spot or of the pinger (nearest to the spot first, then by id), each given its place round it. A
 * newer order replaces an older one.
 */
export function orderBots(ctx: SimContext, p: Readonly<TeamPing>, def: PingOrderDef, pinger: Readonly<KnownSoldier>): void {
  const st = ctx.state;
  const toSpot = (s: Soldier): number => smath.hypot(s.x - p.x, s.y - p.y);
  const near = (s: Soldier): boolean => toSpot(s) <= def.reach || smath.hypot(s.x - pinger.x, s.y - pinger.y) <= def.reach;
  const picked = st.soldiers
    // (The side's own bots: something summoned takes no orders — sim/summons/summon.ts.)
    .filter((s) => s.bot !== null && !s.summon && s.alive && s.seat < 0 && s.id !== pinger.id && friendly(st, pinger, s) && near(s))
    .sort((a, b) => toSpot(a) - toSpot(b) || a.id - b.id)
    .slice(0, def.count);
  const away = smath.hypot(p.x - pinger.x, p.y - pinger.y);
  const face = away > 1 ? smath.atan2(p.y - pinger.y, p.x - pinger.x) : pinger.aim;
  picked.forEach((s, rank) => {
    const a = rank * 2.4;
    const off = rank === 0 ? 0 : ORDER.spread;
    s.bot!.order = { ping: p.id, what: def.order, x: p.x, y: p.y, ox: smath.cos(a) * off, oy: smath.sin(a) * off, face, left: def.time, stay: def.stay, there: false };
  });
}

/**
 * What bot `s` does for its order this tick (null: it has none, or it just ended — the bot patrols on): walk to its
 * place by the spot, then stay there its order's time — looking round (check), watching the way it was sent (go) or
 * sweeping its watch (hold) —, walking back if pushed off it. It gives the order up when its time runs out or no path
 * leads there.
 */
export function orderIntent(ctx: SimContext, s: Soldier, b: BotBrain): Intent | null {
  const o = b.order;
  if (!o) return null;
  const anchor=orderAnchor(ctx,s,o);o.x=anchor.x;o.y=anchor.y;
  o.left -= TICK_DT;
  const riding = ridingPing(ctx.state, o.ping);
  if (riding) {
    o.x = riding.x;
    o.y = riding.y;
  }
  if (o.left <= 0 || o.stay <= 0) return finish(b);
  const gx = o.x + o.ox;
  const gy = o.y + o.oy;
  if(o.follow!==undefined&&smath.hypot(gx-s.x,gy-s.y)<=ORDER.slack)return stand(ctx,s,o);
  if (o.there && smath.hypot(gx - s.x, gy - s.y) <= ORDER.slack) return stand(ctx, s, o);
  const nav = navigate(ctx, s, b, gx, gy);
  if (nav.failed) return finish(b);
  if (nav.arrived) {
    o.there = true;
    return stand(ctx, s, o);
  }
  // On its way it looks where it walks; sent to check a spot, at the spot once near (where an enemy shows first).
  const dx = o.x - s.x;
  const dy = o.y - s.y;
  const look = o.what === "check" && smath.hypot(dx, dy) <= ORDER.preAim ? smath.atan2(dy, dx) : smath.atan2(nav.my, nav.mx);
  return intent(look, nav.mx, nav.my);
}

/** A script's persistent formation uses the same navigation and fighting as ordinary orders. */
export function orderAnchor(ctx:SimContext,s:Soldier,o:BotOrder):{x:number;y:number}{
 const leader=o.follow===undefined?undefined:ctx.state.soldiers.find(p=>p.id===o.follow&&p.alive&&friendly(ctx.state,s,p));
 return leader??o;
}

/** Fight with normal perception and aiming, while keeping the assigned area or formation. */
export function orderFeet(ctx:SimContext,s:Soldier,b:BotBrain,planned:Intent):Intent{
 const o=b.order;if(!o?.leash)return planned;
 const at=orderAnchor(ctx,s,o),dx=s.x-at.x-o.ox,dy=s.y-at.y-o.oy,d=smath.hypot(dx,dy);
 if(d>o.leash){const nav=navigate(ctx,s,b,at.x+o.ox,at.y+o.oy);return {...planned,move:{x:nav.mx,y:nav.my}};}
 if(d>o.leash-.5&&planned.move.x*dx+planned.move.y*dy>0)return {...planned,move:{x:0,y:0}};
 return planned;
}

/** There: it stands, its time running, looking as its order says. */
function stand(ctx: SimContext, s: Soldier, o: BotOrder): Intent {
  o.stay -= TICK_DT;
  if (o.what === "check") return intent(s.aim + ORDER.lookRate * TICK_DT, 0, 0);
  if (o.what === "hold") return intent(o.face + ORDER.sweep * smath.sin(ctx.state.time * ORDER.sway + s.id), 0, 0);
  return intent(o.face, 0, 0);
}

/** The order is over: the bot patrols on from where it is. */
function finish(b: BotBrain): null {
  b.order = null;
  if (b.mode !== "engage") b.mode = "patrol";
  setGoal(b, -1, -1);
  return null;
}

/** The ping `id`, while it is up and rides something (its spot moves with it). */
function ridingPing(st: Readonly<SimState>, id: number): TeamPing | undefined {
  for (const p of st.pings) if (p.id === id) return p.target >= 0 ? p : undefined;
  return undefined;
}

const intent = (aim: number, mx: number, my: number): Intent => ({ move: { x: mx, y: my }, aim, aimDist: 4, fire: false, exact: aim, tolerance: 0, buttons: 0 });
