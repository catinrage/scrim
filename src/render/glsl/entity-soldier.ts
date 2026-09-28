/**
 * The soldier (PLAN §5): boots, legs, belt, pack, vest, shoulders, arms,
 * gloves, the weapon in hand and the headgear, between the joints the CPU
 * rig computes (client/rig/, packed by pack.ts into uExtra), drawn with
 * SOLDIER_PRELUDE's analytic parts so the body has true height, leans with
 * the walls, is lit by LIGHTING and keeps a rim light in the dark.
 *
 * uP[0]: base x, y (where it stands), team, local player (0/1)
 * uP[1]: time, alpha, seed, fallen (0 standing .. 1 lying)
 * uP[2]: rim strength, weapon light on (0/1), 0, 0
 * uExtra: see client/rig/pack.ts (joints; weapon kind, pitch, action, magazine state).
 */
import { SOLDIER_PRELUDE } from "./entity-soldier-common";
import { SOLDIER_PARTS } from "./entity-soldier-parts";
import { WEAPON_GLSL } from "./entity-weapon";

export const SOLDIER_FS = /* glsl */ `${SOLDIER_PRELUDE}
${WEAPON_GLSL}
${SOLDIER_PARTS}

void limb(inout Surf s, vec3 a, vec3 b, float ra, float rb, vec3 col, float px, float fallen, float spec) {
  Hit h = tube(a, b, ra, rb, px);
  // Creases across the cloth.
  float crease = 0.9 + 0.1 * sin(h.s * 24.0 + dot(h.q, vec3(7.0)));
  layHit(s, h, col * crease * bodyAO(h.z, fallen), vec3(0.0), spec, 10.0);
}

void main() {
  setupRay();
  setupBody();
  float px = bodyPx();
  vec2 base = uP[0].xy;
  float time = uP[1].x;
  float seed = uP[1].z;
  float fallen = uP[1].w;
  float night = darkness();
  // Under a roof it is dim by day too (a covered tunnel is dark): the rim and the team colour's own glow grow there.
  float dim = max(night, coveredAt(base) * SHADE_DIM);
  palette(uP[0].z, dim);
  gVeilFloor = uP[0].w > 0.5 ? VEIL_LOCAL : 0.0;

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
  Surf s = surfEmpty();

  // Boots and legs.
  boot(s, uExtra[6].xyz, uExtra[4].w, px, fallen);
  boot(s, uExtra[7].xyz, uExtra[5].w, px, fallen);
  limb(s, kneeL, ankleL + vec3(0.0, 0.0, 0.03), 0.06, 0.05, PANTS, px, fallen, 0.04);
  limb(s, kneeR, ankleR + vec3(0.0, 0.0, 0.03), 0.06, 0.05, PANTS, px, fallen, 0.04);
  limb(s, hipL, kneeL, 0.082, 0.064, PANTS, px, fallen, 0.04);
  limb(s, hipR, kneeR, 0.082, 0.064, PANTS, px, fallen, 0.04);
  if (!RAIDER) {
    Hit kpL = sphere(kneeL + yawFwd(uExtra[4].w) * 0.035, 0.044, px);
    Hit kpR = sphere(kneeR + yawFwd(uExtra[5].w) * 0.035, 0.044, px);
    layHit(s, kpL, VEST * bodyAO(kpL.z, fallen), vec3(0.0), 0.3, 20.0);
    layHit(s, kpR, VEST * bodyAO(kpR.z, fallen), vec3(0.0), 0.3, 20.0);
  }
  // Belt round the hips.
  Hit belt = ellipsoid(pelvis, yawFwd(hipYaw), hr, vec3(0.0, 0.0, 1.0), vec3(0.13, 0.18, 0.11), px);
  float band = smoothstep(0.45, 0.55, belt.q.z);
  float buckle = band * step(0.85, belt.q.x) * step(abs(belt.q.y), 0.2);
  vec3 beltCol = mix(PANTS, STRAP * 1.2, band);
  layHit(s, belt, mix(beltCol, vec3(0.5, 0.42, 0.25), buckle) * bodyAO(belt.z, fallen), vec3(0.0), 0.3, 20.0);

  pack(s, chest, F, R, U, px, fallen);

  // Vest over the torso, straps of the pack over the shoulders.
  Hit ch = ellipsoid(chest + U * 0.02, F, R, U, vec3(0.17, 0.26, 0.28), px);
  float vspec;
  float vteam;
  vec3 vc = vestColor(ch.q, vspec, vteam);
  float straps = packStraps(ch.q);
  vc = mix(vc, STRAP, straps);
  layHit(s, ch, vc * bodyAO(ch.z, fallen), TEAM_EMI * vteam * (1.0 - straps), vspec, 20.0);
  // Neck and a glimpse of the face under the headgear.
  Hit neck = tube(chest + U * 0.2, head - U * 0.04, 0.055, 0.05, px);
  layHit(s, neck, (RAIDER ? TEAM * 0.6 : CLOTH) * bodyAO(neck.z, fallen), vec3(0.0), 0.1, 10.0);
  Hit face = sphere(head, 0.088 * (1.0 + bob), px);
  layHit(s, face, SKIN, vec3(0.0), 0.2, 16.0);

  // Shoulders in team colour, arms, gloves.
  vec3 sleeve = RAIDER ? CLOTH * 0.9 : CLOTH * 1.1;
  vec3 forearm = sleeve;
  limb(s, shL, elL, 0.062, 0.052, sleeve, px, fallen, 0.04);
  limb(s, shR, elR, 0.062, 0.052, sleeve, px, fallen, 0.04);
  Hit sL = sphere(shL - U * 0.01, 0.076 * (1.0 + bob), px);
  Hit sR = sphere(shR - U * 0.01, 0.076 * (1.0 + bob), px);
  // A team patch on each shoulder (the raiders' scarf ends).
  float tL = smoothstep(-0.5, -0.1, sL.q.z);
  float tR = smoothstep(-0.5, -0.1, sR.q.z);
  layHit(s, sL, mix(sleeve, TEAM, tL) * bodyAO(sL.z, fallen), TEAM_EMI * tL, 0.08, 12.0);
  layHit(s, sR, mix(sleeve, TEAM, tR) * bodyAO(sR.z, fallen), TEAM_EMI * tR, 0.08, 12.0);

  // The weapon in hand, then the forearms and hands round it.
  drawWeapon(s, kind, uExtra[14].xyz, uExtra[14].w, uExtra[15].y, uExtra[15].z, uP[2].y, px);
  if (mag > 0.5 && mag != 2.0) drawHeld(s, kind, mag, haL, uExtra[14].w, px);
  limb(s, elL, haL, 0.05, 0.043, forearm, px, fallen, 0.04);
  limb(s, elR, haR, 0.05, 0.043, forearm, px, fallen, 0.04);
  Hit gL = sphere(haL + vec3(0.0, 0.0, 0.012), 0.043, px);
  Hit gR = sphere(haR + vec3(0.0, 0.0, 0.012), 0.043, px);
  layHit(s, gL, GLOVE * bodyAO(gL.z, fallen), vec3(0.0), 0.12, 16.0);
  layHit(s, gR, GLOVE * bodyAO(gR.z, fallen), vec3(0.0), 0.12, 16.0);

  headgear(s, head, fh, rh, U, bob, time, seed, px);

  // Rim: a faint sheen on the silhouette by day, a team-tinted moonlit edge at night.
  float rim = uP[2].x * (0.35 + 0.4 * dim);
  vec3 rimCol = mix(vec3(0.9, 0.88, 0.82), mix(vec3(0.45, 0.58, 0.95), TEAM * 2.0 + 0.1, 0.25), night);
  bodyOutAt(s, base, EYE_H, rim, rimCol, uP[1].y);
}
`;
