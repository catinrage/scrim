/**
 * The soldier (PLAN §5): boots, legs, belt, pack, vest, shoulders, arms,
 * gloves, the weapon in hand and the headgear, between the joints the CPU
 * rig computes (client/rig/, packed by pack.ts into uExtra), drawn with
 * SOLDIER_PRELUDE's analytic parts so the body has true height, leans with
 * the walls, is lit by LIGHTING and keeps a rim light in the dark.
 *
 * Its palette row — its team look's kit (client/looks/team-looks.ts,
 * entity-soldier-skins.ts) — picks the team colour, the colours and camo,
 * the headgear, what is worn over the torso and the pack.
 *
 * uP[0]: base x, y (where it stands, or where it lies fallen), palette row (its team look's first row + its skin), whose
 *        body (client/rig/draw.ts MARK: 0 anyone's, 1 the local player's, 2 a friend's)
 * uP[1]: time, alpha, seed, fallen (0 standing .. 1 lying)
 * uP[2]: rim strength, weapon light on (0/1), the worn kit's first packed float (Phase 6, entity-soldier-worn.ts wornOf;
 *        it was the skin: the row holds that; and an armour's hood, hoodOf), crouch (0 standing .. 1 crouched)
 * uP[3]: the held model's spin and heat animation values — a minigun's barrels' turn (rad) and their heat (0..1), a
 *        chainsaw's chain run (m) and its revs —, and what is worn for what it carries (an atlas row: a minigun's
 *        ammo pack; 0 none): entity-soldier-kit.ts; w (Phase 6) the worn kit's second packed float: a gas mask,
 *        night vision and its glow, a bandage's wrap (entity-soldier-worn.ts)
 * uExtra: see client/rig/pack.ts (joints; weapon kind, pitch, action, magazine state); and what an armour sets in its
 *        joints' spare w (client/rig/armour-draw.ts): [6].w its suit's palette row (0: none), [8].w its cloak (0..1).
 */
import { SOLDIER_PRELUDE } from "./entity-soldier-common";
import { INFECTED_PARTS } from "./entity-soldier-infected";
import { SOLDIER_FIELD } from "./entity-soldier-field";
import { SOLDIER_HEADS } from "./entity-soldier-heads";
import { SOLDIER_KIT } from "./entity-soldier-kit";
import { SOLDIER_PARTS } from "./entity-soldier-parts";
import { SOLDIER_WORN } from "./entity-soldier-worn";
import { weaponGlsl } from "./entity-weapon";
import { BODY_SCRATCH_IN, BODY_SCRATCH_OUT } from "./body-scratch";
import { BODY_LIGHT_FS } from "./body-light";
import { SOLDIER_LIGHT } from "./entity-soldier-light";

/**
 * The soldier's parts, in the order they are laid (each a stretch of main below): boots, legs, knee pads, belt and
 * pack; the vest, the neck and the face; the upper arms and the shoulders; what is carried (the model loop) and what
 * the off hand holds; the forearms, a bandage and the gloves; the headgear; what is worn on the head.
 */
export const SOLDIER_SEGMENTS = 7;

/**
 * The soldier is drawn in passes (load performance: FXC, ANGLE's D3D compiler, takes nearly the square of a
 * program's size, and the whole soldier in one program took minutes): each pass lays its stretch of the parts
 * (SOLDIER_SEGMENTS) over the surface the one before left in the body scratch (render/body-scratch.ts, exactly:
 * RGBA32F), and the bodies' lighting pass (body-light.ts: the soldier's own program, SOLDIER_FS) lights it. The
 * first segment of each pass: what is carried — the model loop, the heaviest stretch by far — has a pass to itself
 * (`bun tools/shader-cost.ts entity:soldier#` shows the three).
 */
export const SOLDIER_PASS_STARTS: readonly number[] = [0, 3, 4];
/** The pass that draws what is carried: the only one a legacy look's custom parts are compiled into (SOLDIER_CUSTOM_PASS_FS). */
export const SOLDIER_CARRY_PASS = 1;

/**
 * The soldier's fragment shader; \`custom\`: with the model atlas's custom parts (the legacy looks: the
 * \`soldier-custom\` program, drawn for a soldier holding one: client/looks/model-custom.ts). \`pass\`: which pass
 * of SOLDIER_PASS_STARTS, its surface to the body scratch (-1: the whole soldier in one program, lit).
 */
export function soldierFs(custom: boolean, pass = -1): string {
  const passes = SOLDIER_PASS_STARTS.length;
  const from = pass < 0 ? 0 : SOLDIER_PASS_STARTS[pass]!;
  const to = pass < 0 || pass === passes - 1 ? SOLDIER_SEGMENTS : SOLDIER_PASS_STARTS[pass + 1]!;
  return /* glsl */ `${SOLDIER_PRELUDE}
// This pass's stretch of the parts [SEG_FROM, SEG_TO), whether a pass came before it, whether it hands its surface on
// (every pass: the bodies' lighting pass lights it) or lights it (the whole soldier).
#define SEG_FROM ${from}
#define SEG_TO ${to}
#define SEG(k) (SEG_FROM <= (k) && (k) < SEG_TO)
${from > 0 ? "#define SURF_IN" : ""}
${pass < 0 ? "" : "#define SURF_OUT\n#define BODY_KIND BODY_SOLDIER"}
${from > 0 ? BODY_SCRATCH_IN : ""}
${pass < 0 ? "" : BODY_SCRATCH_OUT}
${weaponGlsl(custom)}
${SOLDIER_PARTS}
${SOLDIER_FIELD}
${INFECTED_PARTS}
// (Only in the pass that lays it: a pass holds none of the kits' switches of another's — render/shader-features.ts.)
#if SEG(5)
${SOLDIER_HEADS}
#endif
${SOLDIER_KIT}
${SOLDIER_WORN}
${SOLDIER_LIGHT}

#if SEG(0) || SEG(2) || SEG(4)
/**
 * A limb of cloth (creased) in its pattern (camo(): its kind; the cloth's coordinates round and along it). The body
 * draws its limbs in loops the compiler keeps rolled, so the pattern has one call site per pass.
 */
void limb(inout Surf s, vec3 a, vec3 b, float ra, float rb, vec3 col, float px, float fallen, float spec, int pattern, vec3 across, bool cuff, bool arm) {
  // (Bare bones are thin: THIN, the row's.)
  float thin = THIN;
  if (FIELD_KIT && !cuff) ra *= 1.1;
  Hit h = tube(a, b, ra * thin, rb * thin, px);
  if (h.a < 0.002) return;
  if (FIELD_KIT || INFECTED) fitSleeve(h, a, b, ra * thin, rb * thin);
  // Creases across the cloth.
  float crease = 0.9 + 0.1 * sin(h.s * 24.0 + dot(h.q, vec3(7.0)));
#if SEG(0)
  if (INFECTED) {
    col = infectedLimb(h, b - a, across, uP[1].z, arm, cuff);
  }
#endif
  if (pattern != CAMO_NONE) col = camo(col, pattern, vec2((h.q.x - h.q.y) * 0.7 + h.q.z, h.s * length(b - a)));
  if (FIELD_KIT) col = fatigues(h, a, b, across, col, cuff, cuff && ROLLED);
  layHit(s, h, col * crease * bodyAO(h.z, fallen), vec3(0.0), spec, 10.0);
}

#endif

void main() {
  setupRay();
  setupBody();
  float px = bodyPx();
  vec2 base = uP[0].xy;
  float time = uP[1].x;
  float seed = uP[1].z;
  float fallen = uP[1].w;
  float night;
  float dim;
  soldierDress(base, night, dim);

  vec3 pelvis = uExtra[0].xyz;
  float hipYaw = uExtra[0].w;
  vec3 chest = uExtra[1].xyz;
  vec3 head = uExtra[2].xyz;
  float headYaw = uExtra[2].w;
  vec3 fwd = uExtra[3].xyz;
  float bob = uExtra[3].w;
  vec3 kneeL = uExtra[4].xyz;
  vec3 kneeR = uExtra[5].xyz;
  vec3 ankleL = uExtra[6].xyz;
  vec3 ankleR = uExtra[7].xyz;
  vec3 shL = uExtra[8].xyz;
  vec3 shR = uExtra[9].xyz;
  vec3 elL = uExtra[10].xyz;
  vec3 elR = uExtra[11].xyz;
  vec3 haL = uExtra[12].xyz;
  vec3 haR = uExtra[13].xyz;
  int kind = int(uExtra[15].x + 0.5);
  float mag = uExtra[15].w;
  vec3 hr = yawRight(hipYaw);
  vec3 hipL = pelvis - hr * 0.1;
  vec3 hipR = pelvis + hr * 0.1;
  // Torso frame: up the spine, forward out of the chest, right.
  vec3 U = normalize(chest - pelvis + vec3(0.0, 0.0, 1e-4));
  vec3 F = normalize(fwd - U * dot(fwd, U) + vec3(1e-4, 0.0, 0.0));
  vec3 R = cross(U, F);
  // Head frame: faces the aim standing, the chest's way lying.
  vec3 fh = mix(yawFwd(headYaw), F, fallen);
  fh = normalize(fh - U * dot(fh, U) + vec3(1e-4, 0.0, 0.0));
  vec3 rh = cross(U, fh);
  vec3 sleeve = CLOTH * SLEEVE;
  vec3 forearm = ROLLED ? SKIN * 0.9 : sleeve;
  bool armour = TORSO_STYLE == TORSO_HEAVY;
  float pad = (armour ? 0.094 : 0.076) * (1.0 + bob) * mix(0.3, 1.0, THIN);
  // The worn kit (Phase 6: packed in uP[2].z and uP[3].w).
  vec4 worn = wornOf(vec2(uP[2].z, uP[3].w));
#ifdef SURF_IN
  // The surface the pass before left (and the silhouette edge's coverage).
  Surf s = surfIn();
#else
  Surf s = surfEmpty();
#endif

#if SEG(0)
  // Boots and legs.
  boot(s, uExtra[6].xyz, uExtra[4].w, 0.0, px, fallen);
  boot(s, uExtra[7].xyz, uExtra[5].w, uExtra[7].w, px, fallen);
  // Share one copy of the cloth and skin code across the leg and arm pairs.
  // An infected body has bare forearms under its claws. Gloved hands go over carried items in SEG(4).
  for (int i = 0; i < (INFECTED ? 8 : 6) + LOOP_ZERO; i++) {
    bool left = (i & 1) == 0;
    bool arm = i >= 4;
    bool cuff = i >= 6;
    bool thigh = i >= 2;
    vec3 knee = left ? kneeL : kneeR;
    vec3 a = thigh ? (left ? hipL : hipR) : knee;
    vec3 b = thigh ? knee : (left ? ankleL : ankleR) + vec3(0.0, 0.0, 0.03);
    vec2 radii = thigh ? vec2(0.082, 0.064) : vec2(0.06, 0.05);
    if (arm) {
      vec3 elbow = left ? elL : elR;
      a = cuff ? elbow : (left ? shL : shR);
      b = cuff ? (left ? haL : haR) : elbow;
      radii = cuff ? vec2(0.053, 0.033) : vec2(0.062, 0.052);
    }
    limb(s, a, b, radii.x, radii.y, arm ? sleeve : PANTS, px, fallen, 0.04, arm ? CAMO_TOP : CAMO_LEGS, arm ? R : hr, cuff, arm);
  }
  if (KNEES) {
    for (int i = 0; i < 2 + LOOP_ZERO; ++i) {
      vec3 knee = i == 0 ? kneeL : kneeR;
      float yaw = i == 0 ? uExtra[4].w : uExtra[5].w;
      vec3 dir = yawFwd(yaw);
      Hit padHit = sphere(knee + dir * (FIELD_KIT ? 0.045 : 0.035), FIELD_KIT ? 0.06 : 0.044, px);
      vec3 kneeCol = VEST;
      if (FIELD_KIT) {
        vec2 q = vec2(dot(padHit.q, yawRight(yaw)), padHit.q.z) * 0.06;
        float rim = trim(length(q) - 0.046, 0.004);
        float ridge = trim(abs(q.y + abs(q.x) * 0.4) - 0.016, 0.004);
        kneeCol *= 1.65 - 0.9 * rim - 0.76 * ridge;
      }
      layHit(s, padHit, kneeCol * bodyAO(padHit.z, fallen), vec3(0.0), 0.3, 20.0);
    }
  }
  // Belt round the hips.
  Hit belt = ellipsoid(pelvis, yawFwd(hipYaw), hr, vec3(0.0, 0.0, 1.0), vec3(0.13, 0.18, 0.11), px);
  float band = smoothstep(0.45, 0.55, belt.q.z);
  float buckle = band * step(0.85, belt.q.x) * step(abs(belt.q.y), 0.2);
  vec3 beltCol = mix(PANTS, STRAP * 1.2, band);
  if (INFECTED) {
    vec2 rag = belt.q.xy;
    float seam = abs(rag.y + 0.065 * sin(4.0 * rag.x));
    float fold = sin(17.0 * rag.y + 3.1 * sin(5.0 * rag.x + 2.0 * rag.y));
    beltCol = mottled(PANTS, rag * 0.21) * (0.63 + 0.24 * fold + 0.25 * step(0.08, seam));
    beltCol *= 0.58 + 0.42 * smoothstep(0.1, 0.9, -rag.x);
    belt.n = normalize(belt.n + hr * fold * 0.23);
  }
  layHit(s, belt, mix(beltCol, vec3(0.5, 0.42, 0.25), buckle) * bodyAO(belt.z, fallen), vec3(0.0), 0.3, 20.0);

  // (A minigunner's ammo pack takes the place of the kit's own: drawn with the gun, below; so does an armour's back unit.)
  if (uP[3].z < 0.5 && hoodOf(uP[2].z) < 1.5) {
    if (FIELD_KIT && PACK_STYLE != PACK_NONE) fieldPack(s, chest, mat3(F, R, U), px, fallen);
    else pack(s, chest, F, R, U, px, fallen);
#if !defined(NO_PACK_RUCK) || !defined(NO_PACK_BEDROLL)
    packRoll(s, chest, F, R, U, px, fallen);
#endif
  }
#endif

#if SEG(1)
  // Vest over the torso, straps of the pack over the shoulders.
  Hit ch = ellipsoid(chest + U * 0.02, F, R, U, TORSO_R, px);
  float vspec;
  float vteam;
  vec3 vc = vestColor(ch.q, vspec, vteam);
  if (INFECTED) {
    vc = infectedTorso(ch, F, R, U);
    vteam = 0.0;
  }
  float straps = packStraps(ch.q);
  vc = mix(vc, STRAP, straps);
  if (FIELD_KIT) {
    vc *= clothGrain(ch.q.xy * 0.24);
    vc *= 0.48 + 0.52 * smoothstep(0.12, 0.205, length((ch.q * TORSO_R).xy));
  }
  layHit(s, ch, vc * bodyAO(ch.z, fallen), TEAM_EMI * vteam * (1.0 - straps), vspec, 20.0);
  // Neck and a glimpse of the face under the headgear.
  Hit neck = tube(chest + U * 0.2, head - U * 0.04, 0.055 * THIN, 0.05 * THIN, px);
  layHit(s, neck, NECK * bodyAO(neck.z, fallen), vec3(0.0), 0.1, 10.0);
  Hit face = sphere(head, 0.088 * (1.0 + bob), px);
  if (!INFECTED || mod(hoodOf(uP[2].z), 2.0) > 0.5) layHit(s, face, FACE, vec3(0.0), 0.2, 16.0);
#endif

#if SEG(2)
  if (INFECTED) {
    infectedHands(s, haL, haR, elL, elR, U, R, px, fallen);
  } else if (FIELD_KIT) {
    harness(s, chest, mat3(F, R, U), px, fallen);
    fieldShoulders(s, shL, shR, mat3(F, R, U), armour, px, fallen);
  } else {
    Hit sL = sphere(shL - U * (armour ? 0.0 : 0.01), pad, px);
    Hit sR = sphere(shR - U * (armour ? 0.0 : 0.01), pad, px);
    // A team patch on each shoulder (the raiders' scarf ends).
    float tL = (armour ? 1.0 - 0.35 * smoothstep(-0.2, -0.6, sL.q.z) : smoothstep(-0.5, -0.1, sL.q.z)) * PATCH;
    float tR = (armour ? 1.0 - 0.35 * smoothstep(-0.2, -0.6, sR.q.z) : smoothstep(-0.5, -0.1, sR.q.z)) * PATCH;
    layHit(s, sL, mix(sleeve, TEAM, tL) * bodyAO(sL.z, fallen), TEAM_EMI * tL, 0.08, 12.0);
    layHit(s, sR, mix(sleeve, TEAM, tR) * bodyAO(sR.z, fallen), TEAM_EMI * tR, 0.08, 12.0);
  }
#endif

#if SEG(3)
  if (INFECTED) {
    infectedShoulders(s, chest, shL, shR, mat3(F, R, U), px, fallen);
    if (mod(hoodOf(uP[2].z), 2.0) < 0.5) infectedHead(s, head, fh, rh, U, px, fallen, bob);
  }
  // The weapon in hand (its barrels turned and hot) and what is worn for it (a minigun's ammo pack and its chute),
  // then the forearms and hands round it.
  drawCarried(s, kind, uExtra[14].xyz, uExtra[14].w, uExtra[15].y, uExtra[15].z, uP[2].y, mag, uExtra[13].w, uP[3], chest, F, R, U, haL, px, fallen);
  if (mag > 0.5 && mag != 2.0) drawHeld(s, kind, mag, haL, uExtra[14].w, px);
#endif

#if SEG(4)
  if (!INFECTED) for (int i = 0; i < 2 + LOOP_ZERO; i++) limb(s, i == 0 ? elL : elR, i == 0 ? haL : haR, 0.05, 0.043, forearm, px, fallen, 0.04, ROLLED ? CAMO_NONE : CAMO_TOP, R, true, true);
  // A bandage's wrap on the left forearm (Phase 6: the worn kit).
  if (worn.w > 0.01) wrapArm(s, elL, haL, worn.w, fallen, px);
  if (FIELD_KIT) {
    fieldGloves(s, elL, elR, haL, haR, mat3(F, R, U), px, fallen);
  } else if (!INFECTED) {
    float fist = 0.043 * mix(0.4, 1.0, THIN);
    Hit gL = sphere(haL + vec3(0.0, 0.0, 0.012), fist, px);
    Hit gR = sphere(haR + vec3(0.0, 0.0, 0.012), fist, px);
    layHit(s, gL, GLOVE * bodyAO(gL.z, fallen), vec3(0.0), 0.12, 16.0);
    layHit(s, gR, GLOVE * bodyAO(gR.z, fallen), vec3(0.0), 0.12, 16.0);
  }
#endif

#if SEG(5)
  // Soft contact in the recess under the helmet and around the collar.
  if (FIELD_KIT && s.a > 0.002) {
    vec3 toHead = rayAt(s.h) - head;
    float occlusion = smoothstep(0.105, 0.235, length(toHead.xy)) + smoothstep(0.2, 0.54, abs(toHead.z));
    s.alb *= mix(0.34, 1.0, min(1.0, occlusion));
  }
  // (Under an armour's helmet or hood, none: it is drawn over the head instead.)
  if (!INFECTED && mod(hoodOf(uP[2].z), 2.0) < 0.5) headgear(s, head, fh, rh, U, bob, time, seed, px);
#endif
#if SEG(6)
  // Worn equipment over it (Phase 6): a gas mask, night vision.
  wornHead(s, head, fh, rh, U, bob, night, worn, px);
#endif

#ifdef SURF_OUT
  // To the body scratch, for the next pass (or the bodies' lighting pass).
  surfOut(s);
#else
  bodyLit(s, soldierLight(base, night, dim));
#endif
}
`;
}

/** The soldier's passes, without the custom parts (every soldier whose hands hold no legacy look). */
export const SOLDIER_PASS_FS: readonly string[] = SOLDIER_PASS_STARTS.map((_, k) => soldierFs(false, k));
/**
 * The soldier's own program (the entity shader), after its passes (SOLDIER_PASS_FS, render/body-scratch.ts): the
 * bodies' lighting pass, which it shares with the other bodies drawn in passes.
 */
export const SOLDIER_FS = BODY_LIGHT_FS;
/** The whole soldier in one program (the shot harness's perf variants and the skins scenario patch it). */
export const SOLDIER_WHOLE_FS = soldierFs(false);
/** The soldier holding a legacy look (a model with a custom part), whole: every backend but FXC's. */
export const SOLDIER_CUSTOM_FS = soldierFs(true);
/**
 * The passes of a soldier holding a legacy look (FXC's backend): the soldier's own, but the one that draws what is
 * carried built with the custom parts — the one program the legacy looks cost there, not a whole soldier again.
 */
export const SOLDIER_CUSTOM_PASS_FS: readonly string[] = SOLDIER_PASS_FS.map((fs, k) => (k === SOLDIER_CARRY_PASS ? soldierFs(true, k) : fs));
