/**
 * Custom model parts (P7b), the atlas's escape hatch: a part whose shape is
 * `custom` calls customPart() with its number (PartDef.custom), and the
 * function draws what plain parts cannot (a chain, a rotor's blur).
 *
 * 1–8 are today's weapons and grenades exactly as they were drawn before the
 * atlas (render/glsl/entity-weapon.ts: the legacy looks,
 * client/looks/model-legacy.ts), with the old weapon kinds' numbers and the
 * old early-out, so every pixel is what it was. Needs WEAPON_LEGACY first.
 * A new custom part: its function above, one line below, and CUSTOM_PARTS in
 * render/model-atlas.ts.
 */
export const MODEL_CUSTOM = /* glsl */ `
/**
 * Custom part \`id\` of a model drawn at o (its grip), turned by yaw, pitched by pitch, its bore \`bore\` over the
 * grip; anim: (action, light, spin, heat).
 */
void customPart(inout Surf s, int id, vec3 o, float yaw, float pitch, float bore, vec4 anim, float px) {
  if (id >= 6) {
    drawGrenade(s, id, o, yaw, px);
    return;
  }
  float z;
  vec2 q = weaponLocal(o, yaw, pitch, bore, z);
  if (abs(q.y) > 0.12 || q.x < -0.45 || q.x > 0.9) return;
  if (id == 1) drawCarbine(s, q, z, yaw, px, anim.x, anim.y);
  else if (id == 2) drawScattergun(s, q, z, yaw, px, anim.x);
  else if (id == 3) drawLongshot(s, q, z, yaw, px, anim.x, anim.y);
  else if (id == 4) drawSidearm(s, q, z, yaw, px, anim.x, anim.y);
  else drawKnife(s, q, z, yaw, px);
}
`;
