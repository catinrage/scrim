/**
 * The action layer: what the arms are doing besides holding the weapon up.
 * Sim events start actions (reload stages, switches, knife swings, grenade
 * pins and throws, shots that work a pump or bolt); each frame
 * `actionLayer()` turns them into a gun offset, hand targets and weapon
 * state, keyed on the interpolated sim time so they play smoothly at any
 * frame rate and in slow motion. How an item reloads, cycles and swings is
 * its look's (client/looks: reload and cycle styles, a melee fire style);
 * how long its reload takes, its definition's (ITEMS). The layer is written
 * into the rig's own `ActionPose` (nothing allocated while no action plays).
 */
import type { ReloadStage } from "../../sim/state";
import type { ItemId, ReloadDef } from "../../sim/items/types";
import { ITEMS } from "../../sim/content";
import { MAG_STAGES, reloadOf, SHELL_START, stageDuration } from "../../sim/items/reload";
import { PIN_TIME, REDRAW_TIME, THROW_TIME } from "../../sim/content/items-legacy";
import { anchorsOf, cycleScale, lookOf } from "../looks";
import { MAG_STATE } from "./body";
import { keyHand, keyNum, onBody, onGun, type HandKeys, type NumKeys } from "./keys";
import { CYCLE_TIME, magReload, NO_OFFSET, shellCycle, shellPump, shellStart, shotCycle, type ActionLayer, type GunOffset } from "./reloads";
import { hammerBack, shownMode, suppressorLayer, type ToggleAction } from "./toggle";
import { holdOf } from "./holds";
import { kitLayer, type KitAction } from "./kit-hands";

export interface ReloadAction {
  stage: ReloadStage;
  /** Sim time the stage began, and the weapon being loaded. */
  stageStart: number;
  weapon: ItemId;
}

export interface ActionState {
  reload: ReloadAction | null;
  /** Last shot (pump / bolt cycle). */
  shot: { at: number; weapon: ItemId } | null;
  /** Weapon switch: lower the old, swap, raise the new over `dur`. */
  draw: { at: number; dur: number; from: ItemId | null; to: ItemId } | null;
  melee: { at: number; heavy: boolean } | null;
  /** Grenade pin pulled (lob: an underhand throw is coming). */
  pin: { at: number; lob: boolean } | null;
  /** Grenade thrown; the next is raised after the swing. */
  thrown: { at: number; lob: boolean; kind: ItemId } | null;
  // appended (Phase 3: the item mechanics)
  /** A charge building (a revolver's hammer coming back) since `at`. */
  charge: { at: number; item: ItemId } | null;
  /** A toggle's channel under way (a suppressor screwed on or off). */
  toggle: ToggleAction | null;
  // appended (Phase 6: equipment)
  /** A channel on the kit under way (a bandage wound, a medkit, a crate set down, a mask, goggles: rig/kit-hands.ts). */
  kit: KitAction | null;
}

export const createActions = (): ActionState => ({ reload: null, shot: null, draw: null, melee: null, pin: null, thrown: null, charge: null, toggle: null, kit: null });

/** What the action layer decides this frame. */
export interface ActionPose extends ActionLayer {
  /** Weapon in the hand (the old one while it is lowered in a switch; null: hand empty). */
  shown: ItemId | null;
  /** Extra shoulder turn (rad; + turns the right shoulder back). */
  twist: number;
  /** The mode the model shows, when an action says (a can coming off or going on); absent: the item's own. */
  mode?: number;
  // appended (Phase 6)
  /** Down on one knee for it (a crate set down: rig/kit-hands.ts), 0..1: the rig crouches at least this far. */
  kneel: number;
}

/** Fraction of a switch spent lowering the old weapon. */
export const LOWER_SHARE = 0.35;
const LOWERED: GunOffset = { forward: -0.17, right: 0.06, up: -0.26, yaw: -0.55, pitch: -0.75 };
const LINEAR: NumKeys = [
  [0, 0],
  [1, 1],
];

/** `out` = a + (b − a) k, field by field. */
function blendOffsetTo(out: GunOffset, a: GunOffset, b: GunOffset, k: number): GunOffset {
  out.forward = a.forward + (b.forward - a.forward) * k;
  out.right = a.right + (b.right - a.right) * k;
  out.up = a.up + (b.up - a.up) * k;
  out.yaw = a.yaw + (b.yaw - a.yaw) * k;
  out.pitch = a.pitch + (b.pitch - a.pitch) * k;
  return out;
}

/** `out` = a copy of `o` (the pose's own offset is written, never shared). */
const copyOffset = (out: GunOffset, o: GunOffset): GunOffset => blendOffsetTo(out, o, o, 0);

/** A new, empty action pose: the rig keeps one and hands it to `actionLayer` every frame. */
export const actionPose = (): ActionPose => ({ shown: null, gun: { ...NO_OFFSET }, action: 0, mag: MAG_STATE.In, left: null, right: null, twist: 0, kneel: 0, crane: 0 });

/** `out` takes what a layer does (as `{ ...out, ...layer }` would, its gun offset copied in). */
function takeLayer(out: ActionPose, l: ActionLayer): ActionPose {
  copyOffset(out.gun, l.gun);
  out.action = l.action;
  out.mag = l.mag;
  out.left = l.left;
  out.right = l.right;
  out.crane = l.crane ?? 0;
  return out;
}

/** Where a stage starts along a magazine reload (fraction of the reload time). */
function stageOffset(reload: Extract<ReloadDef, { kind: "mag" }>, stage: ReloadStage): number {
  let at = 0;
  for (const [name, share] of reload.stages ?? MAG_STAGES) {
    if (name === stage) return at;
    at += share;
  }
  return 0;
}

/** A reload in progress: its timing is the item's (its definition), its keys its look's style on its model's anchors. */
function reloadLayer(r: ReloadAction, now: number): ActionLayer | null {
  const look = lookOf(r.weapon);
  const def = ITEMS.find(r.weapon);
  if (!look || !def) return null;
  const reload = reloadOf(def);
  const since = Math.max(0, now - r.stageStart);
  if (reload.kind === "shell") {
    const g = anchorsOf(look.model);
    if (look.reload !== "shell-tube" || !g) return null;
    const start = reload.start ?? SHELL_START;
    // No event marks the first shell's fetch: after the lift, the hand is already at the pouch.
    if (r.stage === "start") return since < start ? shellStart(g, since) : shellCycle(g, Math.min(1, 0.3 + (0.7 * (since - start)) / reload.perShell));
    // Each `shell` event is a shell going in; the cycle runs to the next one.
    if (r.stage === "shell") return shellCycle(g, (since / reload.perShell) % 1);
    if (r.stage === "bolt") return shellPump(g, since);
    return null;
  }
  if (reload.kind !== "mag") return null;
  const dur = Math.max(stageDuration(reload, r.stage), 1e-3);
  const u = stageOffset(reload, r.stage) + (Math.min(since, dur) / reload.time);
  return magReload(look, Math.min(u, 1));
}

/** The knife: a sweeping slash right to left, or a wound-up stab straight ahead (right hand in the aim frame). */
function knifeLayer(heavy: boolean, t: number): { right: ActionLayer["right"]; twist: number; yaw: number } | null {
  if (heavy) {
    if (t > 0.6) return null;
    const keys: HandKeys = [
      [0, onBody(0.3, 0.21, 1.1)],
      [0.15, onBody(0.04, 0.24, 1.26)],
      [0.24, onBody(0.72, 0.04, 1.3)],
      [0.36, onBody(0.66, 0.05, 1.28)],
      [0.6, onBody(0.3, 0.21, 1.1)],
    ];
    const twist = keyNum(t, [
      [0, 0],
      [0.15, 0.35],
      [0.24, -0.35],
      [0.36, -0.3],
      [0.6, 0],
    ]);
    return { right: keyHand(t, keys), twist, yaw: keyNum(t, [[0, 0], [0.15, 0.3], [0.24, 0.42], [0.6, 0]]) };
  }
  if (t > 0.42) return null;
  const keys: HandKeys = [
    [0, onBody(0.3, 0.21, 1.1)],
    [0.08, onBody(0.14, 0.42, 1.3)],
    [0.15, onBody(0.58, 0.18, 1.26)],
    [0.22, onBody(0.36, -0.28, 1.18)],
    [0.42, onBody(0.3, 0.21, 1.1)],
  ];
  const twist = keyNum(t, [
    [0, 0],
    [0.08, 0.45],
    [0.22, -0.55],
    [0.42, 0],
  ]);
  const yaw = keyNum(t, [
    [0, 0],
    [0.08, 1.1],
    [0.15, 0.25],
    [0.22, -0.9],
    [0.42, 0],
  ]);
  return { right: keyHand(t, keys), twist, yaw };
}

/** Grenade in hand: the pin pulled with the off hand, then the arm cocked (overhand) or dropped low (lob). */
function cockLayer(lob: boolean, t: number): ActionLayer & { twist: number } {
  const cocked = lob ? onBody(-0.1, 0.3, 0.82) : onBody(-0.22, 0.3, 1.62);
  const forwardArm = lob ? onBody(0.4, -0.14, 1.15) : onBody(0.46, -0.12, 1.46);
  return {
    gun: { ...NO_OFFSET },
    action: 0,
    mag: t < PIN_TIME + 0.12 ? MAG_STATE.Pin : MAG_STATE.In,
    right: keyHand(t, [
      [0, onBody(0.24, 0.15, 1.2)],
      [PIN_TIME, onBody(0.22, 0.12, 1.25)],
      [PIN_TIME + 0.2, cocked],
    ]),
    left: keyHand(t, [
      [0, onBody(0.15, -0.12, 1.16)],
      [PIN_TIME * 0.6, onGun(0, -0.03, 0.05)],
      [PIN_TIME, onBody(0.18, -0.3, 1.15)],
      [PIN_TIME + 0.2, forwardArm],
    ]),
    twist: keyNum(t, [
      [PIN_TIME, 0],
      [PIN_TIME + 0.2, lob ? 0.35 : 0.65],
    ]),
  };
}

/** After a throw the hand fetches the next grenade from the belt and raises it (the sim's REDRAW_TIME). */
const REDRAW_AT = THROW_TIME + 0.12;
const REDRAW_END = REDRAW_TIME;
const BELT = onBody(0.02, 0.24, 0.95);
const READY = onBody(0.24, 0.15, 1.2);

/** The throw: the arm swings through (overhand, or underhand for a lob) and follows through. */
function throwLayer(lob: boolean, t: number): { right: ActionLayer["right"]; left: ActionLayer["left"]; twist: number } {
  const right: HandKeys = lob
    ? [
        [0, onBody(-0.1, 0.3, 0.82)],
        [0.1, onBody(0.45, 0.14, 1.05)],
        [THROW_TIME, onBody(0.4, 0.05, 1.25)],
        [REDRAW_AT, BELT],
        [REDRAW_END, READY],
      ]
    : [
        [0, onBody(-0.22, 0.3, 1.62)],
        [0.1, onBody(0.5, 0.12, 1.62)],
        [THROW_TIME, onBody(0.34, -0.16, 0.98)],
        [REDRAW_AT, BELT],
        [REDRAW_END, READY],
      ];
  const left: HandKeys = [
    [0, lob ? onBody(0.4, -0.14, 1.15) : onBody(0.46, -0.12, 1.46)],
    [THROW_TIME, onBody(0.05, -0.3, 1.02)],
    [REDRAW_END, onBody(0.15, -0.12, 1.16)],
  ];
  const twist = keyNum(t, [
    [0, lob ? 0.35 : 0.65],
    [0.1, -0.35],
    [THROW_TIME, -0.25],
    [REDRAW_END, 0],
  ]);
  return { right: keyHand(t, right), left: keyHand(t, left), twist };
}

/**
 * The action pose at sim time `now` for a soldier holding `inHand`
 * (`grenadeHold` > 0 while a pinned grenade is held), written into `out`.
 */
export function actionLayer(st: ActionState, now: number, inHand: ItemId | null, grenadeHold: number, out: ActionPose = actionPose()): ActionPose {
  out.shown = inHand;
  copyOffset(out.gun, NO_OFFSET);
  out.action = 0;
  out.mag = MAG_STATE.In;
  out.left = null;
  out.right = null;
  out.twist = 0;
  out.mode = undefined;
  out.kneel = 0;
  out.crane = 0;
  // Switching: lower the old weapon, swap, raise the new one.
  const d = st.draw;
  if (d && now < d.at + d.dur) {
    const t = Math.max(0, now - d.at) / Math.max(d.dur, 1e-3);
    const lower = d.from !== null && d.from !== d.to ? LOWER_SHARE : 0;
    if (t < lower) {
      out.shown = d.from;
      blendOffsetTo(out.gun, NO_OFFSET, LOWERED, keyNum(t / lower, LINEAR));
    } else {
      out.shown = d.to;
      blendOffsetTo(out.gun, LOWERED, NO_OFFSET, keyNum((t - lower) / (1 - lower), LINEAR));
    }
    return out;
  }
  const r = st.reload;
  if (r && r.weapon === inHand) {
    const layer = reloadLayer(r, now);
    if (layer) return takeLayer(out, layer);
  }
  // A toggle's channel: the hands work it as its look says, and the model shows the can go or come.
  const tg = st.toggle;
  if (tg && tg.item === inHand && now < tg.at + tg.dur) {
    const look = lookOf(inHand);
    const u = Math.max(0, now - tg.at) / Math.max(tg.dur, 1e-3);
    const layer = look?.toggle === "suppressor" ? suppressorLayer(look, tg, u) : null;
    if (layer) {
      takeLayer(out, layer);
      out.mode = shownMode(tg, u, ITEMS.find(tg.item)?.modes?.length ?? 1);
      return out;
    }
  }
  // A channel on the kit (Phase 6): the hands wind a bandage, open a medkit, set a crate down, pull a mask on, tip
  // goggles down (rig/kit-hands.ts), as the channel's look says.
  const kt = st.kit;
  if (kt && now < kt.at + kt.dur) {
    const u = Math.min(1, Math.max(0, now - kt.at) / Math.max(kt.dur, 1e-3));
    const look = lookOf(inHand);
    const layer = kitLayer(kt, u, look && !holdOf(look).inHand ? (anchorsOf(look.model)?.support ?? null) : null);
    takeLayer(out, layer);
    out.kneel = layer.kneel;
    return out;
  }
  // A charge building: the hammer comes back with it (the model's action channel).
  const ch = st.charge;
  if (ch && ch.item === inHand) {
    const trigger = ITEMS.find(ch.item)?.fire;
    const time = trigger && "trigger" in trigger ? (trigger.trigger.charge?.time ?? 0) : 0;
    if (time > 0) out.action = hammerBack(now - ch.at, time);
  }
  const shot = st.shot;
  const look = lookOf(inHand);
  // The pump or bolt its look works after a shot, as slow or as quick as the gun cycles (client/looks/cycle.ts).
  if (shot && look?.cycle && shot.weapon === inHand) {
    const t = (now - shot.at) / cycleScale(look);
    const layer = t < CYCLE_TIME[look.cycle] ? shotCycle(look, t) : null;
    if (layer) takeLayer(out, layer);
  }
  // A blade in hand swings (a melee fire style).
  if (look?.fire === "melee" && st.melee) {
    const k = knifeLayer(st.melee.heavy, now - st.melee.at);
    if (k) {
      out.right = k.right;
      out.twist = k.twist;
      copyOffset(out.gun, NO_OFFSET);
      out.gun.yaw = k.yaw;
    }
  }
  const thrown = st.thrown;
  if (thrown && now - thrown.at < REDRAW_END) {
    const t = now - thrown.at;
    const k = throwLayer(thrown.lob, t);
    out.right = k.right;
    out.left = k.left;
    out.twist = k.twist;
    // The grenade leaves the hand at the top of the swing; the next is raised after it.
    out.shown = t < 0.1 ? thrown.kind : t < REDRAW_AT ? null : inHand;
    return out;
  }
  if (st.pin && grenadeHold > 0) {
    const c = cockLayer(st.pin.lob, now - st.pin.at);
    takeLayer(out, c);
    out.twist = c.twist;
    out.shown = inHand;
    return out;
  }
  return out;
}
