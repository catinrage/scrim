/**
 * A handgun's words (the model atlas's part kit, model-kit.ts, at a pistol's
 * scale): a slide with its serrations and ejection port, the sights riding
 * it, a trigger and its guard, a hammer, a magazine's base plate, an
 * accessory rail, a muzzle's crown. The pistols' models (pistols-models-*.ts)
 * are written in them. The weapon frame is the rig's: origin at the firing
 * hand's grip, x along the barrel, y right, z up, metres.
 *
 * Everything is solid, so a pistol reads from above in the hands (its slide's
 * top, a suppressor, a revolver's cylinder) and from its side lying on the
 * floor (the grip's rake, the trigger guard, the hammer, the magazine).
 */
import type { WeaponGeometry, WPoint } from "../../rig/holds";
import { box, disc, P, tube } from "../model-parts";
import type { MaterialId, PartDef, RestPose } from "../model-types";

/** A gun on the floor lies on its left side, its right side up (its profile). */
export const ON_SIDE: RestPose = { roll: Math.PI / 2 };

/** A point in the weapon frame. */
export const W = (x: number, y: number, z: number): WPoint => ({ x, y, z });

/** A pistol's anchors (the rig's grips, the effects' muzzle, port and magazine well): the fields as given. */
export const anchors = (g: WeaponGeometry): WeaponGeometry => g;

/** A dark, blued magazine in the off hand (the held magazine's colour, linear). */
export const MAG_BLACK: readonly [number, number, number] = [0.03, 0.032, 0.035];

/**
 * A slide from x0 to x1 (centre height z, half width w and height h), riding back by `travel` (anim action): its
 * rear serrations (`serrations` of them over `rear` m), then the rest; `nose` m at the front taper to `noseH` (a
 * chamfered or slanted front). `bevel`: how round its edges are.
 */
export function slideParts(x0: number, x1: number, o: { w: number; h: number; z: number; travel: number; mat: MaterialId; rear?: number; serrations?: number; nose?: number; noseH?: number; bevel?: number }): PartDef[] {
  const rear = x0 + (o.rear ?? (x1 - x0) * 0.22);
  const nose = o.nose ?? 0;
  const common = { mat: o.mat, w: o.w, h: o.h, z: o.z, bevel: o.bevel ?? 0.0025, anim: "action" as const, travel: o.travel };
  const parts: PartDef[] = [box(x0, rear, { ...common, detail: "serrate", n: o.serrations ?? 8 }), box(rear, x1 - nose, common)];
  if (nose > 0) parts.push(box(x1 - nose, x1, { ...common, h1: o.noseH ?? o.h * 0.75 }));
  return parts;
}

/** The ejection port on a slide's top, a little right of centre: the barrel's hood showing through (it rides the slide). */
export function ejectionPort(x0: number, x1: number, o: { top: number; y: number; w: number; travel: number; mat?: MaterialId }): PartDef {
  return box(x0, x1, { mat: o.mat ?? "gunmetal", w: o.w, h: 0.0011, y: o.y, z: o.top + 0.0002, bevel: 0.0008, anim: "action", travel: o.travel });
}

/** A port cut in a gun's right side (a receiver's, a slide's): a dark slot laid on its face at y. */
export function sidePort(x0: number, x1: number, o: { y: number; z: number; h: number; mat?: MaterialId; travel?: number }): PartDef {
  const moving = o.travel !== undefined ? { anim: "action" as const, travel: o.travel } : {};
  return box(x0, x1, { mat: o.mat ?? "black", w: 0.0007, h: o.h, y: o.y, z: o.z, bevel: 0.0006, ...moving });
}

/**
 * Sights on a top at `top`: a rear notch block at x `rear` and a front post at `front`, riding the slide
 * (travel: anim action; 0: fixed, on a barrel or a frame).
 */
export function sights(rear: number, front: number, o: { top: number; travel: number; mat?: MaterialId; rearW?: number; tall?: number }): PartDef[] {
  const mat = o.mat ?? "black";
  const h = o.tall ?? 0.0027;
  const ride = o.travel > 0 ? { anim: "action" as const, travel: o.travel } : {};
  return [
    box(rear - 0.0045, rear + 0.0045, { mat, w: o.rearW ?? 0.0068, h, z: o.top + h, bevel: 0.0012, ...ride }),
    box(front - 0.003, front + 0.0022, { mat, w: 0.0019, h, z: o.top + h, bevel: 0.0008, ...ride }),
  ];
}

/**
 * A trigger guard hanging under a frame whose bottom is at `top`, from x0 (where it meets the grip) to x1 (its
 * front), its bottom bar at `bottom`: the bar and the front bow, raked back at its top by `rake` (0: square); a
 * `hook` is the finger rest at its front foot.
 */
export function triggerGuard(x0: number, x1: number, o: { top: number; bottom: number; w: number; mat: MaterialId; rake?: number; hook?: boolean; thick?: number }): PartDef[] {
  const t = o.thick ?? 0.0027;
  const rake = o.rake ?? 0;
  const tall = (o.top - o.bottom) / 2;
  // The bow leans back at the top: its foot at x1, its top back by the rake.
  const lean = Math.tan(rake) * tall;
  const parts: PartDef[] = [
    box(x0, x1 - t, { mat: o.mat, w: o.w, h: t, z: o.bottom + t, bevel: 0.0015 }),
    box(x1 - 2 * t - lean, x1 - lean, { mat: o.mat, w: o.w, h: tall + t * 0.5, z: (o.top + o.bottom) / 2 + t * 0.5, bevel: 0.0015, turn: { pitch: rake } }),
  ];
  if (o.hook) parts.push(box(x1 - t * 1.4, x1 + t * 1.6, { mat: o.mat, w: o.w * 0.9, h: t * 1.2, z: o.bottom + t * 0.4, bevel: 0.0015, turn: { pitch: -0.5 } }));
  return parts;
}

/** The trigger: a blade hanging `len` from the frame's bottom `top` at x, its foot curled forward. */
export function trigger(x: number, o: { top: number; len: number; mat: MaterialId; w?: number }): PartDef {
  return box(x - 0.0024, x + 0.0024, { mat: o.mat, w: o.w ?? 0.0032, h: o.len / 2, z: o.top - o.len / 2, bevel: 0.0012, turn: { pitch: 0.22 } });
}

/**
 * An exposed hammer at the back of a frame: its body at x (height z) and a spur raked back over it; it rides
 * back by `travel` as the action says (a revolver's, cocked by its charge).
 */
export function hammer(x: number, o: { z: number; mat: MaterialId; w?: number; travel?: number; spur?: number }): PartDef[] {
  const w = o.w ?? 0.0036;
  const ride = o.travel ? { anim: "action" as const, travel: o.travel } : {};
  const spur = o.spur ?? 0.009;
  return [
    box(x - 0.0045, x + 0.0045, { mat: o.mat, w, h: 0.0075, z: o.z, bevel: 0.0014, turn: { pitch: -0.35 }, ...ride }),
    box(x - 0.004 - spur, x - 0.002, { mat: o.mat, w: w * 1.2, h: 0.0022, z: o.z + 0.0072, bevel: 0.001, detail: "serrate", n: 4, turn: { pitch: 0.28 }, ...ride }),
  ];
}

/**
 * The magazine's base plate at the foot of a grip (the kit's `grip` at x: `top`, `len`, `rake`), a little
 * proud of it all round; it hides while the magazine is out (anim mag).
 */
export function magBase(x: number, o: { top: number; len: number; rake: number; depth: number; w: number; mat: MaterialId; thick?: number }): PartDef {
  const t = o.thick ?? 0.0034;
  const down = o.len + t * 0.6;
  const cx = x - Math.sin(o.rake) * down;
  const cz = o.top - Math.cos(o.rake) * down;
  return box(cx - o.depth * 1.06, cx + o.depth * 1.06, { mat: o.mat, w: o.w * 1.08, h: t, z: cz, bevel: 0.0014, anim: "mag", turn: { pitch: -o.rake } });
}

/** An accessory rail under a dust cover (its bottom at z): a ribbed strip of cross slots. */
export function underRail(x0: number, x1: number, o: { z: number; w: number; mat: MaterialId }): PartDef {
  return box(x0, x1, { mat: o.mat, w: o.w, h: 0.0028, z: o.z + 0.0028, bevel: 0.001, detail: "ribs", n: Math.max(2, Math.round((x1 - x0) / 0.01)) });
}

/** A muzzle's crown poking out of a slide's face at x (radius r, bore height z): the dark bore in its cap. */
export function crown(x0: number, x1: number, o: { r: number; z: number; mat?: MaterialId }): PartDef {
  return tube(x0, x1, { mat: o.mat ?? "gunmetal", r: o.r, z: o.z, solid: true, bevel: 0.0012, detail: "bore", param: o.r * 0.62 });
}

/** A round knob standing out of a side at (x, y, z): a cocking knob, a safety's lever (a disc on its side). */
export function knob(x: number, y: number, z: number, o: { r: number; h: number; mat: MaterialId; travel?: number }): PartDef {
  const ride = o.travel ? { anim: "action" as const, travel: o.travel } : {};
  return { ...disc(P(x, y, z), { mat: o.mat, r: o.r, h: o.h, bevel: 0.0012, ...ride }), turn: { yaw: 0, pitch: 0, roll: Math.PI / 2 } };
}
