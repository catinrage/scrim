/**
 * What a soldier carries, drawn (the Phase 3 heavies): the item in hand —
 * its pump or bolt travelled, its light on, its magazine where the reload has
 * it, its rotary barrels turned and its hot steel glowing (the model's
 * action, light, spin and heat channels) — and what the soldier wears for an
 * item it carries: a minigun's ammo pack on its back (a model of the atlas,
 * square to the torso) and the feed chute from the pack's outlet to the gun's
 * feed (both models' `hose`, atlas H7): a sagging run of ribbed steel. While
 * the belt is out of the gun in a reload its end hangs by the gun, and the
 * off hand brings it back (MAG_STATE Out, InHand).
 *
 * The weapon and the pack go through one call of the model loop (a loop the
 * compiler keeps rolled): the loop is in the soldier program once.
 *
 * uP[3] (client/rig/draw.ts): the barrels' turn (rad: a revolver's cylinder, its chambers turned), their heat (0..1),
 * the atlas row of what is worn (0: none). \`crane\` (uExtra[13].w, client/rig/pack.ts): a revolver's crane swung out
 * (0..1: its cylinder in a reload).
 */
export const SOLDIER_KIT = /* glsl */ `
const vec3 CHUTE_DARK = vec3(0.07, 0.085, 0.045);
const vec3 CHUTE_RIB = vec3(0.26, 0.27, 0.22);

/** A point of model \`row\`'s frame (its H7 hose) placed at o, turned by yaw and pitched by pitch (drawModel's frame, no roll). */
vec3 kitPoint(vec3 o, float yaw, float pitch, vec3 p) {
  vec3 f = vec3(cos(yaw) * cos(pitch), sin(yaw) * cos(pitch), sin(pitch));
  vec3 r = vec3(-sin(yaw), cos(yaw), 0.0);
  return o + f * p.x + r * p.y + cross(f, r) * p.z;
}

/** The feed chute from a to b, bulging by \`bulge\` off the straight line (a sag, a swing outward): three ribbed runs of a quadratic curve. */
void feedChute(inout Surf s, vec3 a, vec3 b, vec3 bulge, float px, float fallen) {
  vec3 m = (a + b) * 0.5 + bulge;
  vec3 p0 = a;
  float len = length(b - a) / 3.0;
  for (int i = 1; i <= 3 + LOOP_ZERO; i++) {
    float t = float(i) / 3.0;
    vec3 p1 = mix(mix(a, m, t), mix(m, b, t), t);
    Hit h = tube(p0, p1, 0.024, 0.024, px);
    // Its links' ribs round it, a dull steel sheen along the top.
    float rib = smoothstep(0.55, 0.85, 0.5 + 0.5 * cos(h.s * len / 0.011 * 6.2832));
    layHit(s, h, mix(CHUTE_DARK, CHUTE_RIB, rib) * bodyAO(h.z, fallen), vec3(0.0), 0.5, 28.0);
    p0 = p1;
  }
}

/**
 * The item in hand at atlas row \`row\` (its grip at o, along yaw, pitched by pitch: its action, light, magazine and
 * \`kit\` — uP[3] — its spin and heat) and what is worn for it (kit.z: an ammo pack's row) on the torso frame (chest,
 * F, U), with the chute from the pack to the gun's feed (\`hand\`: the off hand, which brings the belt in a reload).
 */
void drawCarried(inout Surf s, int row, vec3 o, float yaw, float pitch, float action, float light, float mag, float crane, vec4 kit, vec3 chest, vec3 F, vec3 R, vec3 U, vec3 hand, float px, float fallen) {
  int worn = int(kit.z + 0.5);
  // The pack against the back, square to the torso, riding a little low.
  vec3 po = chest - F * 0.245 - U * 0.035;
  float pyaw = atan(F.y, F.x);
  float ppitch = asin(clamp(F.z, -1.0, 1.0));
  int n = worn > 0 ? 2 : 1;
  for (int k = 0; k < n; k++) {
    bool back = k == 1;
    drawModel(s, back ? worn : row, back ? po : o, back ? pyaw : yaw, back ? ppitch : pitch, 0.0,
      back ? vec4(0.0) : vec4(action, light, kit.x, kit.y), back ? vec4(0.0) : vec4(mag, crane, 0.0, 0.0), px);
  }
  // A legacy gun's custom part, after the loop (render/glsl/model.ts drawCustom): out of the loop, in the program once.
  drawCustom(s, px);
  if (worn <= 0 || row <= 0) return;
  vec4 outlet = mdl(worn, 7);
  vec4 feed = mdl(row, 7);
  if (outlet.w < 0.5 || feed.w < 0.5) return;
  vec3 a = kitPoint(po, pyaw, ppitch, outlet.xyz);
  vec3 b = kitPoint(o, yaw, pitch, feed.xyz);
  // In a reload the belt is out: its end hangs by the gun, then the off hand brings it back (MAG_STATE Out, InHand).
  if (mag > 1.5 && mag < 2.5) b -= vec3(0.0, 0.0, 0.12);
  else if (mag > 0.5 && mag < 1.5) b = hand + vec3(0.0, 0.0, 0.02);
  // It sags, and swings out round the wearer's hip.
  feedChute(s, a, b, R * 0.09 - U * 0.05, px, fallen);
}
`;
