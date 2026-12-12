/**
 * The soldier's kit, part by part (soldier track): boots, what is worn over
 * the torso, the pack. Which one is the skin's (entity-soldier-skins.ts
 * `palette`, from client/rig/skins.ts); the headgear is in
 * entity-soldier-heads.ts.
 *
 * Over the torso: the raiders' leather chest rig with its brass bandolier
 * and crimson scarf (Desert Raiders), a hoodie with crew-coloured shoulders
 * (Street Crew), a canvas chest rig over tiger stripe with an X harness on
 * the back (Guerrilla), a coyote plate carrier over a dark shirt
 * (Mercenary); the task force's black plate carrier with mag pouches (Task
 * Force), a heavy vest with a collar and a cobalt ID panel across the back
 * (Urban SWAT), a snow-camo parka under a light rig (Arctic), a light rig
 * over woodland camo (Recon). On the back: a satchel, a small pack with a
 * rolled blanket across its top, an assault pack with its cobalt ID panel,
 * a big ruck with a roll on top, or nothing. And, for a body that wears
 * nothing (an actor's look: a skeleton), its ribs.
 *
 * Readability (PLAN §10): from above at play zoom a soldier is ~30 px, so the
 * team colour covers what the camera sees most — head, shoulders, often the
 * back — in hues far from the sand's orange: a blue-leaning crimson and a
 * cobalt.
 *
 * What is worn over the torso and each pack is a shader feature (render/shader-features.ts `TORSO_<NAME>`,
 * `PACK_<NAME>`): where FXC compiles, a match's programs hold only what its teams' kits and its actors wear. A new
 * one is wrapped the same way.
 */
import { SKIN_GLSL } from "./entity-soldier-skins";

export const SOLDIER_PARTS = /* glsl */ `${SKIN_GLSL}
/**
 * Sky-facing parts high on the body see more light; legs under the torso less. Judged up the body as it would be
 * standing, so a crouched soldier's torso is not shaded as if it were its legs.
 */
float bodyAO(float z, float fallen) { return mix(mix(0.55, 1.0, smoothstep(0.05, 1.3, z / (1.0 - 0.36 * gCrouch))), 0.9, fallen); }

// (Each function below only in the pass that calls it — entity-soldier.ts SEG —: a pass holds none of the kits'
// switches of another's: render/shader-features.ts.)
#if SEG(0)
/** A boot at the ankle, along yaw, its toes pitch rad down (a kneeling soldier's rear boot, on its toes; 0 flat). */
void boot(inout Surf s, vec3 ankle, float yaw, float pitch, float px, float fallen) {
  vec3 f = yawFwd(yaw);
  float cp = cos(pitch);
  float sp = sin(pitch);
  // Soft shoes (a thief's): slimmer and shorter than a boot, no laces.
  float soft = SOFT_SHOES ? 1.0 : 0.0;
  float toes = 0.13 - 0.02 * soft;
  vec3 heel = ankle + vec3(-f.xy * 0.05 * cp, -0.035 + 0.05 * sp);
  vec3 toe = ankle + vec3(f.xy * toes * cp, -0.05 - toes * sp);
  Hit b = tube(heel, toe, 0.056 - 0.009 * soft, 0.05 - 0.008 * soft, px);
  float lace = (1.0 - smoothstep(0.012, 0.02, abs(dot(b.q.xy, yawRight(yaw).xy)))) * step(0.2, b.s) * step(b.s, 0.75) * step(0.02, b.q.z) * (1.0 - soft);
  vec3 col = BOOT * (1.0 - 0.35 * lace) * bodyAO(b.z + 0.25, fallen);
  if (FIELD_KIT) {
    float u = dot(b.q.xy, yawRight(yaw).xy);
    float stitch = abs(fract(b.s * 7.0) - 0.5);
    float crossLace = 1.0 - smoothstep(0.08, 0.22, abs(stitch - abs(u) * 13.0));
    col *= 1.0 + lace * (crossLace * 1.35 - 0.28);
    col *= 1.0 - 0.47 * (1.0 - smoothstep(0.016, 0.044, abs(b.s - 0.79)));
    col *= 0.55 + 0.45 * smoothstep(-0.02, 0.023, b.q.z);
  }
  // Trainers (Street Crew): a dark sole under the white.
  if (TORSO_STYLE == TORSO_HOODIE) col *= mix(0.25, 1.0, smoothstep(-0.02, 0.012, b.q.z));
  layHit(s, b, col, vec3(0.0), FIELD_KIT ? 0.11 : 0.35, 24.0);
}

#endif

#if SEG(1)
/** Pouch tops along the front edge (the seams between them), for q on the torso's unit sphere. */
float pouchSeams(vec3 q, float n) { return 1.0 - smoothstep(0.02, 0.045, abs(fract(q.y * n + 0.5) - 0.5)); }

/**
 * What is worn over the torso ellipsoid, laid out for the view from above;
 * q: the hit on the unit sphere (x out of the chest, y right, z up the
 * spine), so |q.y| near 1 is a shoulder, q.x > 0 the chest side, q.x < 0 the
 * back. spec: its shine; team: how much of it is the team's colour (it glows
 * a little).
 */
vec3 vestColor(vec3 q, out float spec, out float team) {
  spec = 0.08;
  team = 0.0;
  float shoulder = smoothstep(0.58, 0.7, abs(q.y));
  float strap = 1.0 - smoothstep(0.05, 0.08, abs(abs(q.y) - 0.42));
  float frontEdge = smoothstep(0.62, 0.72, q.x) * (1.0 - shoulder);
  float seam = pouchSeams(q, 2.4);
  // The top's pattern (in the program once, whatever wears it: a chest rig, a parka, a light rig).
#if !defined(NO_TORSO_CHESTRIG) || !defined(NO_TORSO_PARKA) || !defined(NO_TORSO_LIGHTRIG)
  vec3 cloth = CAMO_TOP != CAMO_NONE ? camo(CLOTH, CAMO_TOP, torsoCloth(q)) : CLOTH;
#endif
#ifndef NO_TORSO_BANDOLIER
  if (TORSO_STYLE == TORSO_BANDOLIER) {
    // Earth-brown tunic, a leather chest rig with a bandolier of brass rounds, a crimson
    // scarf over the shoulders and down the back.
    vec3 c = CLOTH * (0.85 + 0.15 * vnoise(q.yz * 18.0));
    c = mix(c, VEST, max(strap, frontEdge));
    c = mix(c, VEST * 1.5 * (1.0 - 0.5 * seam), frontEdge);
    float diag = abs(q.y * 0.8 - q.x * 0.6 + 0.05);
    float band = (1.0 - smoothstep(0.1, 0.13, diag)) * (1.0 - shoulder);
    float rounds = band * step(0.5, fract((q.y * 0.6 + q.x * 0.8) * 9.0)) * step(diag, 0.07);
    c = mix(c, STRAP, band);
    c = mix(c, vec3(0.72, 0.52, 0.2), rounds);
    float back = smoothstep(-0.15, -0.35, q.x);
    float fold = 0.8 + 0.3 * sin(atan(q.y, q.x) * 9.0 + q.z * 4.0);
    float scarf = max(shoulder, back);
    c = mix(c, TEAM * fold, scarf);
    spec = mix(0.06, 0.9, rounds * (1.0 - scarf));
    team = scarf;
    return c;
  }
#endif
#ifndef NO_TORSO_HOODIE
  if (TORSO_STYLE == TORSO_HOODIE) {
    // Fleece, a kangaroo pocket, the drawstrings at the neck; raglan shoulders and a stripe down the back in the crew's colour.
    vec3 c = CLOTH * (0.88 + 0.2 * vnoise(q.yz * 24.0));
    float pocket = smoothstep(0.5, 0.58, q.x) * (1.0 - smoothstep(-0.12, -0.04, q.z)) * step(-0.8, q.z) * (1.0 - smoothstep(0.4, 0.47, abs(q.y)));
    c = mix(c, CLOTH * 0.6, pocket * 0.7);
    float cord = smoothstep(0.66, 0.72, q.x) * step(0.1, q.z) * (1.0 - smoothstep(0.012, 0.028, abs(abs(q.y) - 0.1)));
    c = mix(c, STRAP, cord);
    float stripe = (1.0 - smoothstep(0.07, 0.1, abs(q.y))) * smoothstep(-0.25, -0.4, q.x);
    float crew = max(smoothstep(0.55, 0.66, abs(q.y)), stripe);
    c = mix(c, TEAM * (0.78 + 0.12 * vnoise(q.yz * 24.0)), crew);
    team = crew;
    return c;
  }
#endif
#ifndef NO_TORSO_CHESTRIG
  if (TORSO_STYLE == TORSO_CHESTRIG) {
    // Tiger stripe; a canvas rig of four pouches across the chest, its X harness on the back, and a crimson
    // neckerchief whose ends lie over the shoulders.
    vec3 c = cloth;
    float rig = smoothstep(0.46, 0.56, q.x) * step(q.z, 0.3) * step(-0.55, q.z) * (1.0 - shoulder);
    c = mix(c, VEST * (0.85 + 0.25 * vnoise(q.yz * 30.0)) * (1.0 - 0.45 * pouchSeams(q, 3.2)), rig);
    float cross1 = abs(q.y * 0.85 + q.z * 0.75);
    float cross2 = abs(q.y * 0.85 - q.z * 0.75);
    float harness = (1.0 - smoothstep(0.05, 0.08, min(cross1, cross2))) * smoothstep(-0.1, -0.25, q.x) * (1.0 - shoulder);
    c = mix(c, STRAP, max(harness, strap * step(0.15, q.z) * (1.0 - rig)));
    float fold = 0.8 + 0.3 * sin(atan(q.y, q.x) * 9.0 + q.z * 4.0);
    float scarf = smoothstep(0.62, 0.74, abs(q.y)) * smoothstep(-0.2, 0.3, q.z);
    c = mix(c, TEAM * fold, scarf);
    team = scarf;
    return c;
  }
#endif
#ifndef NO_TORSO_TANCARRIER
  if (TORSO_STYLE == TORSO_TANCARRIER) {
    // A coyote plate carrier over a dark shirt: plates front and back joined by padded straps over the top (from
    // above a tan slab round the neck), rows of webbing on the plates; the shirt at the sides under the arms and at the
    // collar; a crimson badge on the back plate.
    vec3 c = CLOTH * (0.9 + 0.15 * vnoise(q.yz * 26.0));
    float underArm = smoothstep(0.5, 0.58, abs(q.y)) * (1.0 - smoothstep(0.2, 0.42, abs(q.x))) * step(q.z, 0.55);
    float collar = smoothstep(0.84, 0.9, q.z) * (1.0 - smoothstep(0.22, 0.3, abs(q.y)));
    float carrier = (1.0 - underArm) * (1.0 - collar) * (1.0 - smoothstep(0.7, 0.8, abs(q.y)));
    float plates = smoothstep(0.25, 0.35, abs(q.x)) * step(q.z, 0.62);
    float webbing = mix(1.0, 0.8 + 0.2 * step(0.5, fract(q.z * 6.5)), plates);
    c = mix(c, VEST * webbing * (0.92 + 0.14 * vnoise(q.yz * 34.0)), carrier);
    c = mix(c, VEST * 0.8 * (1.0 - 0.5 * seam), frontEdge * step(q.z, 0.4));
    float badge = (1.0 - smoothstep(0.17, 0.21, abs(q.y))) * smoothstep(-0.55, -0.65, q.x) * step(0.05, q.z) * step(q.z, 0.4);
    c = mix(c, TEAM * 0.9, badge);
    team = badge;
    return c;
  }
#endif
#ifndef NO_TORSO_HEAVY
  if (TORSO_STYLE == TORSO_HEAVY) {
    // A heavy vest: a high collar, big pouches along the front, the cobalt ID panel across the whole back.
    vec3 c = VEST * (0.9 + 0.2 * vnoise(q.yz * 30.0));
    c = mix(c, STRAP * 1.2 * (1.0 - 0.6 * pouchSeams(q, 2.0)), frontEdge * step(q.z, 0.45));
    float collar = smoothstep(0.74, 0.84, q.z) * (1.0 - smoothstep(0.42, 0.54, abs(q.y)));
    c = mix(c, STRAP * 0.8, collar);
    c = mix(c, CLOTH, shoulder);
    float panel = (1.0 - smoothstep(0.46, 0.52, abs(q.y))) * smoothstep(0.05, -0.12, q.x) * step(-0.45, q.z) * (1.0 - collar);
    c = mix(c, TEAM * (0.85 + 0.1 * vnoise(q.yz * 40.0)), panel);
    team = panel;
    spec = 0.12;
    return c;
  }
#endif
#ifndef NO_TORSO_SNEAK
  if (TORSO_STYLE == TORSO_SNEAK) {
    // A close dark knit, ribbed, its roll neck up; a sling's webbing from the left shoulder down across the back to
    // the right hip, stitched in the crew's colour, and the tool roll it carries low on the back.
    vec3 c = CLOTH * (0.86 + 0.14 * sin(q.z * 70.0)) * (1.0 - 0.3 * smoothstep(0.8, 0.9, q.z));
    float across = q.y * 0.78 + q.z * 0.62 - 0.08;
    float sling = 1.0 - smoothstep(0.06, 0.09, abs(across));
    float stitch = (1.0 - smoothstep(0.012, 0.03, abs(abs(across) - 0.05))) * sling;
    float roll = smoothstep(-0.48, -0.6, q.x) * (1.0 - smoothstep(0.3, 0.36, abs(q.y - 0.12))) * (1.0 - smoothstep(0.13, 0.18, abs(q.z + 0.3)));
    c = mix(c, STRAP, sling);
    c = mix(c, VEST * (0.8 + 0.3 * step(0.5, fract(q.y * 5.0))), roll);
    c = mix(c, TEAM, stitch);
    team = stitch;
    return c;
  }
#endif
#ifndef NO_TORSO_JACKET
  if (TORSO_STYLE == TORSO_JACKET) {
    // A watchman's jacket: a dark collar, epaulettes and a zip; reflective braces over the shoulders and a pale panel
    // across the upper back, the firm's name blocked out on it; a badge on the left breast.
    vec3 c = CLOTH * (0.9 + 0.14 * vnoise(q.yz * 26.0));
    float braces = smoothstep(0.4, 0.46, abs(q.y)) * (1.0 - smoothstep(0.6, 0.66, abs(q.y))) * smoothstep(0.1, 0.3, q.z);
    float panel = (1.0 - smoothstep(0.34, 0.4, abs(q.y))) * smoothstep(-0.28, -0.42, q.x) * smoothstep(0.05, 0.15, q.z);
    float letters = panel * step(0.3, fract(q.y * 7.0 + 0.5)) * (1.0 - smoothstep(0.08, 0.12, abs(q.z - 0.42)));
    float tabs = smoothstep(0.7, 0.76, abs(q.y)) * smoothstep(0.25, 0.45, q.z) * (1.0 - smoothstep(0.12, 0.2, abs(q.x)));
    float zip = (1.0 - smoothstep(0.012, 0.03, abs(q.y))) * step(0.3, q.x);
    float badge = (1.0 - smoothstep(0.05, 0.085, length(vec2(q.y + 0.33, q.z - 0.32)))) * step(0.4, q.x);
    c = mix(c, VEST, max(smoothstep(0.82, 0.9, q.z), tabs));
    c = mix(c, STRAP * 1.6, zip);
    c = mix(c, TEAM, braces);
    c = mix(c, GEAR * (1.0 - 0.7 * letters), panel);
    c = mix(c, vec3(0.6, 0.58, 0.5), badge);
    spec = mix(0.08, 1.3, max(badge, zip * 0.5));
    team = max(braces, panel * 0.5);
    return c;
  }
#endif
#if !defined(NO_TORSO_PARKA) || !defined(NO_TORSO_LIGHTRIG)
  if (TORSO_STYLE == TORSO_PARKA || TORSO_STYLE == TORSO_LIGHTRIG) {
    // Camo (snow or woodland) under a light rig: pouches across the chest, shoulder straps.
    vec3 c = cloth;
    float rig = smoothstep(0.52, 0.62, q.x) * step(q.z, 0.25) * step(-0.5, q.z) * (1.0 - shoulder);
    c = mix(c, VEST * (0.9 + 0.2 * vnoise(q.yz * 30.0)) * (1.0 - 0.5 * pouchSeams(q, 2.8)), rig);
    c = mix(c, STRAP, strap * step(0.1, q.z) * (1.0 - rig));
    return c;
  }
#endif
#ifndef NO_TORSO_SUIT
  if (TORSO_STYLE == TORSO_SUIT) {
    // A suit's own cloth all over (an armour's: client/looks/armour/suits.ts), in its weave: side panels in its second
    // colour under the arms, a yoke seam across the shoulders, a sealed seam down the front. (What is worn over it is
    // the armour's own pieces.)
    vec3 c = CAMO_TOP != CAMO_NONE ? camo(CLOTH, CAMO_TOP, torsoCloth(q)) : CLOTH;
    float side = smoothstep(0.52, 0.62, abs(q.y)) * (1.0 - smoothstep(0.3, 0.5, abs(q.x))) * step(q.z, 0.5);
    float yoke = 1.0 - smoothstep(0.015, 0.04, abs(q.z - 0.62));
    float front = (1.0 - smoothstep(0.012, 0.03, abs(q.y))) * step(0.4, q.x) * step(q.z, 0.6);
    c = mix(c, VEST * (0.9 + 0.12 * vnoise(q.yz * 30.0)), side);
    c *= 1.0 - 0.3 * max(yoke, front);
    spec = 0.14;
    return c;
  }
#endif
#ifndef NO_TORSO_RIBS
  if (TORSO_STYLE == TORSO_RIBS) {
    // A ribcage (an actor's look: a skeleton): hoops of bone round the chest, dark between them; the spine down
    // the back and the breastbone down the front whole.
    float rib = smoothstep(-0.35, 0.2, sin(q.z * 24.0));
    float keel = 1.0 - smoothstep(0.07, 0.13, abs(q.y));
    return VEST * mix(0.14, 1.0, max(rib, keel));
  }
#endif
#ifndef NO_TORSO_CARRIER
  // Plate carrier over slate fatigues: padded shoulder straps, three mag pouches along the front edge.
  vec3 c = VEST * (0.9 + 0.2 * vnoise(q.yz * 30.0));
  c = mix(c, STRAP * 1.15, strap);
  c = mix(c, STRAP * 1.3 * (1.0 - 0.6 * seam), frontEdge);
  c = mix(c, CLOTH, shoulder);
  return c;
#else
  return CLOTH;
#endif
}

/** Straps of the pack over the shoulders (none without a pack). */
float packStraps(vec3 q) {
  if (PACK_STYLE == PACK_NONE) return 0.0;
  return (1.0 - smoothstep(0.07, 0.11, abs(abs(q.y) - 0.5))) * smoothstep(0.35, 0.6, q.z) * step(q.x, 0.6);
}

#endif

#if SEG(0)
/** A roll (blanket, mat) lying across the back from A to B: two straps round it, the wound layers at its ends. */
void bedroll(inout Surf s, vec3 a, vec3 b, float r, vec3 col, float px, float fallen) {
  Hit h = tube(a, b, r, r, px);
  float tie = 1.0 - smoothstep(0.03, 0.06, min(abs(h.s - 0.22), abs(h.s - 0.78)));
  vec3 c = col * (0.88 + 0.18 * vnoise(vec2(h.s * 20.0, h.q.z * 30.0)));
  if (FIELD_KIT) {
    float wrap = abs(h.s - 0.5) - 0.28;
    float edge = 1.0 - smoothstep(0.0, 0.012, abs(abs(wrap) - 0.049));
    c *= 0.8 + 0.18 * cos(35.0 * h.s + 13.0 * h.q.x);
    c = mix(c, STRAP * 0.43, tie);
    c = mix(c, vec3(0.29, 0.255, 0.18), edge * 0.75);
  } else c = mix(c, STRAP, tie);
  layHit(s, h, c * bodyAO(h.z, fallen), vec3(0.0), 0.06, 10.0);
}

void pack(inout Surf s, vec3 chest, vec3 F, vec3 R, vec3 U, float px, float fallen) {
  if (PACK_STYLE == PACK_NONE) return;
#ifndef NO_PACK_SATCHEL
  if (PACK_STYLE == PACK_SATCHEL) {
    // A leather satchel low on the back, its flap buckled.
    Hit sat = ellipsoid(chest - F * 0.17 - U * 0.02, F, R, U, vec3(0.088, 0.155, 0.17), px);
    float flap = smoothstep(0.1, 0.2, sat.q.z) * step(-0.2, -sat.q.x);
    layHit(s, sat, mix(PACK, STRAP * 1.4, flap) * bodyAO(sat.z, fallen), vec3(0.0), 0.1, 12.0);
    return;
  }
#endif
#ifndef NO_PACK_BEDROLL
  if (PACK_STYLE == PACK_BEDROLL) {
    // A small canvas pack, a blanket rolled across its top.
    Hit p = ellipsoid(chest - F * 0.165 - U * 0.04, F, R, U, vec3(0.08, 0.14, 0.15), px);
    float flap = smoothstep(0.15, 0.25, p.q.z) * step(p.q.x, 0.3);
    layHit(s, p, mix(PACK, STRAP * 1.3, flap) * (0.9 + 0.2 * vnoise(p.q.yz * 20.0)) * bodyAO(p.z, fallen), vec3(0.0), 0.08, 10.0);
    return;
  }
#endif
#ifndef NO_PACK_RUCK
  if (PACK_STYLE == PACK_RUCK) {
    // A big ruck: compression straps down it, a lid; a roll on top.
    Hit p = ellipsoid(chest - F * 0.2 - U * 0.01, F, R, U, vec3(0.11, 0.185, 0.23), px);
    float straps = 1.0 - smoothstep(0.03, 0.06, abs(abs(p.q.y) - 0.45));
    float lid = smoothstep(0.35, 0.45, p.q.z);
    vec3 c = PACK * (0.9 + 0.2 * vnoise(p.q.yz * 18.0));
    c = mix(c, PACK * 0.8, lid);
    c = mix(c, STRAP, straps * (1.0 - lid));
    layHit(s, p, c * bodyAO(p.z, fallen), vec3(0.0), 0.08, 12.0);
    return;
  }
#endif
#ifndef NO_PACK_ASSAULT
  Hit p = ellipsoid(chest - F * 0.18 + U * 0.02, F, R, U, vec3(0.092, 0.175, 0.21), px);
  float zip = 1.0 - smoothstep(0.03, 0.06, abs(p.q.y) - 0.0) * 1.0;
  float panel = step(0.3, abs(p.q.y)) * step(p.q.z, 0.5);
  vec3 c = PACK * (1.0 + 0.4 * panel) * (0.9 + 0.2 * vnoise(p.q.yz * 20.0));
  c = mix(c, vec3(0.02), zip * 0.3 * step(-p.q.x, 0.9));
  // The ID panel on the flap, the team colour the camera sees on a soldier's back.
  float id = (1.0 - smoothstep(0.36, 0.44, abs(p.q.y))) * smoothstep(0.0, 0.12, p.q.z) * step(p.q.x, 0.2);
  c = mix(c, TEAM * (0.8 + 0.15 * vnoise(p.q.yz * 40.0)), id);
  layHit(s, p, c * bodyAO(p.z, fallen), TEAM_EMI * id, 0.08, 12.0);
#endif
}
#endif
`;