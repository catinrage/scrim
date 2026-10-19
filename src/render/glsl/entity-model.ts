/**
 * The `model` entity shader (foundation §3.10, P7b): one model of the atlas
 * drawn where it is — a weapon lying (or tumbling) on the floor, a display in
 * a scenario, and later projectiles, racks, emplacements, drones and vehicles
 * — with the soldiers' machinery (SOLDIER_PRELUDE): the camera ray met by
 * every part, lit by LIGHTING at its true height, a rim light, the play-zoom
 * silhouette edge, the fog of war judged on the floor where it lies, the
 * weather's mist where each fragment is and the smoke veil; it writes its
 * depth (EntityDraw.depth). Its fog of war is judged over its base point at
 * the height uP[3].z gives: the floor it lies on (a weapon on the ground, on a
 * rack's top) or the height it flies at (a grenade in the air).
 *
 * uP[0]: x, y, z, yaw — a legacy weapon (the atlas's legacy rest flag): where it lies; any other model: its origin
 * uP[1]: atlas row, pitch, roll, scale (< 0 the soldiers' draw scale, as items in hand; 0 or 1 life size; else ×)
 * uP[2]: action, light, spin, heat (the model's animation)
 * uP[3]: base x, y and height (where the fog of war judges it: the floor it lies on, or where it flies), contact
 *        shadow strength (0 none; the shadow lies on that floor; < 0 aloft, client/looks/model-draw.ts ModelPlace:
 *        no shadow, and its fringe and outline write their depth at that height, not the floor's)
 * uExtra[0]: the magazine's MAG_STATE, turret yaw, barrel pitch, wheel turn (every draw sets it: NO_ANIM2 when still)
 * uExtra[1], [2] (a vehicle's hull only, Phase 8): steering (rad), embers (0..1), parts, ghost; livery rgb, scorch
 *        (0..1). parts (Buildings): how many of its parts are drawn (0: all — a site shows what is built of it).
 *        ghost: 0 a thing that is; else its whole part is a plan's colour (1 it may stand there: green, 2 it may
 *        not: red; 0 none) and its fraction how much of it is there (a plan held up: 1.5; 0.3: seen through)
 */
import { BODY_SCRATCH_OUT } from "./body-scratch";
import { SOLDIER_PRELUDE } from "./entity-soldier-common";
import { modelLoop } from "./entity-weapon";

/**
 * The space a model is drawn in, and how it is lit (bodyOutAt's arguments: entity-soldier-common.ts BodyLight), for
 * the model's own program and the bodies' lighting pass (body-light.ts, a model drawn in passes). Requires
 * SOLDIER_PRELUDE and MODEL_DEFS (mdl) before it.
 */
export const MODEL_LIGHT = /* glsl */ `
/** Draw in a space scaled by sc (across the floor, up) about the world's origin, as setupBody() does for the soldiers. */
void setupScale(vec2 sc) {
  gScale = sc;
  rO.xy /= sc.x;
  rD.xy *= sc.y / sc.x;
  gEdgePx = gPxWorld / sc.x;
  gEdgeW = gEdgePx * 1.1;
}

/** The model's space by its scale (uP[1].w: < 0 the soldiers' draw scale, as items in hand; 0 or 1 life size; else ×). */
void modelSpace() {
  float scale = uP[1].w;
  if (scale < 0.0) setupBody();
  else if (scale != 1.0 || uVisual.x != 0.0) setupScale(vec2((scale > 0.0 ? scale : 1.0) * (1.0 + uVisual.x)));
}

/** Does atlas row \`row\` lie as a legacy weapon (its header's flag)? */
bool modelLegacy(int row) { return (int(mdl(row, 0).z + 0.5) & 1) != 0; }

/**
 * How a model is lit: a legacy weapon judged on the floor where it lies, any other model over its base; a cool rim by
 * night — but none for a fixture of the building (its header's flag 4: a door, a switch), lit as the walls round it are.
 */
BodyLight modelLight(bool legacy) {
  BodyLight l;
  l.base = legacy ? uP[0].xy : uP[3].xy;
  l.fogZ = legacy ? 0.0 : uP[3].z;
  int flags = int(mdl(int(uP[1].x + 0.5), 0).z + 0.5);
  bool fixture = (flags & 4) != 0;
  l.rim = fixture ? 0.0 : 0.15 * darkness();
  l.rimCol = vec3(0.5, 0.6, 0.8);
  // A hull seen through (a plan held up, uExtra[1].w): its fraction is how much of it is there.
  l.alpha = (flags & 2) != 0 && uExtra[1].w > 0.0 ? fract(uExtra[1].w) : 1.0;
  l.alpha *= 1.0 + uVisual.y;
  // Aloft (a drone in the air): its rotors' blur and outline at its height, so no wall or roof under it cuts them.
  if (uP[3].w < 0.0) gFringeZ = uP[3].z;
  return l;
}
`;

/**
 * The model shader; `custom`: with the atlas's custom parts (the legacy looks: the `model-custom` program, drawn
 * for a model with a custom part: client/looks/model-custom.ts). `surface`: its surface to the body scratch, for the
 * bodies' lighting pass to light (render/body-scratch.ts); else it lights it itself. `paged`: its loop follows a
 * model through the atlas's pages (the `model-paged` program, drawn for a model of more than PAGE_PARTS parts).
 */
export function modelFs(custom: boolean, surface = false, paged = false): string {
  return /* glsl */ `${SOLDIER_PRELUDE}
${modelLoop(custom, paged)}
${MODEL_LIGHT}
${surface ? `#define SURF_OUT\n#define BODY_KIND BODY_MODEL\n${BODY_SCRATCH_OUT}` : ""}

void main() {
  setupRay();
  modelSpace();
  float px = bodyPx();
  int row = int(uP[1].x + 0.5);
  float yaw = uP[0].w;
  vec3 at = uP[0].xyz / vec3(gScale.x, gScale.x, gScale.y);
  Surf s = surfEmpty();
  vec4 head = mdl(row, 0);
  vec4 rest = mdl(row, 3);
  int flags = int(head.z + 0.5);
  if ((flags & 2) != 0) {
    // A vehicle's hull (Phase 8): its steering, embers, livery and scorch.
    gSteer = uExtra[1].x;
    gEmbers = uExtra[1].y;
    gLivery = uExtra[2].rgb;
    gScorch = uExtra[2].w;
    gParts = int(uExtra[1].z + 0.5);
    gGhost = floor(uExtra[1].w);
  }
  // One drawModel call for both kinds of draw (FXC inlines every call site). A legacy weapon lying on the floor,
  // exactly as before the atlas: the grip \`mid\` behind where it lies, the bore 2 cm up, still; any other model at its
  // origin, pitched, rolled and animated.
  bool legacy = (flags & 1) != 0;
  vec3 f = yawFwd(yaw);
  vec3 o = legacy ? vec3(at.xy - f.xy * rest.x, at.z - head.y + 0.02) : at;
  float roll = legacy ? 0.0 : uP[1].z;
  drawModel(s, row, o, yaw, legacy ? 0.0 : uP[1].y, roll, legacy ? vec4(0.0) : uP[2], legacy ? vec4(0.0) : uExtra[0], px);
  drawCustom(s, px);
  if (legacy) {
    // Its contact shadow while it lies.
    vec2 q = flatAt(0.0, at.xy, yaw);
    float sh = (1.0 - smoothstep(0.0, 0.06, sdRoundBox(q, rest.zw, 0.03))) * 0.45 * (1.0 - smoothstep(0.0, 0.4, at.z));
    lay(s, sh, 0.0, vec3(0.0, 0.0, 1.0), vec3(0.0), vec3(0.0), 0.0, 8.0);
  } else if (uP[3].w > 0.0) {
    // A soft contact shadow: the model's bounds as they lie (turned by its roll), a little inside them, on the floor
    // under it, softer the bigger it is.
    vec4 b1 = mdl(row, 1);
    vec4 b2 = mdl(row, 2);
    vec2 size = vec2(0.5 * (b2.x - b1.x) * 0.9, (abs(cos(roll)) * 0.5 * (b2.y - b1.y) + abs(sin(roll)) * 0.5 * (b2.z - b1.z)) * 0.55);
    float soft = max(0.02, 0.35 * min(size.x, size.y));
    float floorZ = uP[3].z / gScale.y;
    vec2 q = flatAt(floorZ, uP[3].xy / gScale.x, yaw);
    float sh = (1.0 - smoothstep(-soft, soft, sdRoundBox(q, size, min(size.y, soft)))) * uP[3].w;
    lay(s, sh, floorZ, vec3(0.0, 0.0, 1.0), vec3(0.0), vec3(0.0), 0.0, 8.0);
  }
#ifdef SURF_OUT
  // To the body scratch, for the bodies' lighting pass.
  surfOut(s);
#else
  // Lit once (one call site).
  bodyLit(s, modelLight(legacy));
#endif
}
`;
}

/** Every model without a custom part, lit (the whole model in one program: the looks-perf tool's). */
export const MODEL_FS = modelFs(false);
/**
 * Every model without a custom part: its surface, drawn before the bodies' lighting pass (glsl/entities.ts
 * ENTITY_PRE_PASSES; the model's own program is that pass: body-light.ts).
 */
export const MODEL_SURFACE_FS = modelFs(false, true);
/** A model with a custom part (a legacy look), whole: every backend but FXC's. */
export const MODEL_CUSTOM_FS = modelFs(true);
/** A model with a custom part: its surface, drawn before the bodies' lighting pass (FXC's backend). */
export const MODEL_CUSTOM_SURFACE_FS = modelFs(true, true);
/** A model of more than a page of the atlas, whole; and its surface (as MODEL_FS and MODEL_SURFACE_FS). */
export const MODEL_PAGED_FS = modelFs(false, false, true);
export const MODEL_PAGED_SURFACE_FS = modelFs(false, true, true);
