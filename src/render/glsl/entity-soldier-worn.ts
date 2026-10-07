/**
 * Worn equipment on the soldier (Phase 6; client/kit-worn.ts packs it into uP[2].z and uP[3].w: `wornOf`):
 *
 *  - the gas mask (0 .. 1 as it is pulled on): a grey-olive rubber
 *    face piece over the headgear's front, two glass eyes in steel rims, the
 *    filter canister on its left cheek pointing forward and down — from above
 *    a dark snout with a drum on it —, the straps back over the head;
 *  - night vision (0 none, 1 + how far down): a black binocular
 *    hinged on a mount at the brow, tipped up over the helmet while off,
 *    down over the eyes while on; its lenses glow phosphor green while it is
 *    switched on, faintly by day, plainly at night (thermal goggles the same,
 *    their lenses dark germanium glowing a dull amber);
 *  - a bandage's wrap round the left forearm (0 .. 1 as it is
 *    wound): white gauze in turns, blood seeping through here and there.
 *
 * Each is drawn only when its value says so: a uniform per draw, so a body
 * without them costs nothing more.
 */
export const SOLDIER_WORN = /* glsl */ `
const vec3 MASK_RUBBER = vec3(0.085, 0.094, 0.078);
const vec3 MASK_FILTER = vec3(0.19, 0.22, 0.11);
const vec3 KIT_BLACK = vec3(0.028, 0.03, 0.034);
const vec3 GAUZE = vec3(0.8, 0.78, 0.72);
const vec3 GAUZE_BLOOD = vec3(0.36, 0.035, 0.025);

/**
 * The gas mask, pulled on by \`on\` (0 under the chin .. 1 over the face). From straight above the headgear hides the
 * face, so the mask's snout and its filter drum reach out past the brim: that is what reads as a mask.
 */
void gasMask(inout Surf s, vec3 head, vec3 fh, vec3 rh, vec3 uh, float k, float on, float px) {
  vec3 at = head + fh * mix(0.05, 0.1, on) - uh * mix(0.11, 0.035, on);
  Hit m = ellipsoid(at, fh, rh, uh, vec3(0.078, 0.088, 0.08) * k, px);
  // Moulded rubber: a ridge round the eyes, a paler rim where it seals on the face.
  float ridge = 1.0 - smoothstep(0.02, 0.08, abs(m.q.z - 0.3));
  float seal = smoothstep(0.3, 0.0, m.q.x);
  vec3 rubber = MASK_RUBBER * (0.85 + 0.35 * ridge + 0.5 * seal);
  layHit(s, m, rubber, vec3(0.0), 0.35, 26.0);
  // The eyes: glass in steel rims, looking forward and a little up.
  for (int i = 0; i < 2 + LOOP_ZERO; i++) {
    float side = i == 0 ? 1.0 : -1.0;
    vec3 c = at + fh * 0.056 + uh * 0.04 + rh * (side * 0.043);
    Hit rim = ellipsoid(c, fh, rh, uh, vec3(0.018, 0.031, 0.031) * k, px);
    layHit(s, rim, vec3(0.32, 0.33, 0.35), vec3(0.0), 0.9, 60.0);
    Hit lens = ellipsoid(c + fh * 0.008 + uh * 0.002, fh, rh, uh, vec3(0.013, 0.024, 0.024) * k, px);
    layHit(s, lens, vec3(0.015, 0.024, 0.032), vec3(0.0), 2.4, 170.0);
  }
  // The speaking diaphragm on the snout.
  Hit dia = sphere(at + fh * 0.068 - uh * 0.012 + rh * 0.014, 0.024 * k, px);
  layHit(s, dia, KIT_BLACK * 1.4, vec3(0.0), 0.5, 40.0);
  // The filter drum on its left cheek, out forward past the brim, ribbed, its grille at the end.
  vec3 f0 = at + fh * 0.045 - uh * 0.012 - rh * 0.05;
  vec3 f1 = f0 + fh * 0.1 + uh * 0.004 - rh * 0.022;
  Hit can = tube(f0, f1, 0.036 * k, 0.038 * k, px);
  float rib = 0.78 + 0.22 * step(0.5, fract(can.s * 4.0 + 0.25));
  float grille = smoothstep(0.84, 0.93, can.s);
  layHit(s, can, mix(MASK_FILTER * rib, KIT_BLACK, grille), vec3(0.0), 0.3, 22.0);
  // The straps back over the headgear, once it is on.
  Hit strap = ellipsoid(head + uh * 0.03 - fh * 0.02, fh, rh, uh, vec3(0.158, 0.15, 0.137) * k, px);
  float band = (1.0 - smoothstep(0.012, 0.03, abs(strap.q.x + 0.1))) * step(-0.25, strap.q.z) * smoothstep(0.7, 1.0, on);
  lay(s, strap.a * band, strap.z + 0.002, strap.n, MASK_RUBBER * 1.2, vec3(0.0), 0.2, 12.0);
}

/**
 * Night vision on the brow: \`down\` 0 tipped up over the helmet .. 1 down over the eyes; \`glow\` its lenses lit —
 * over 2 (wornOf) thermal goggles: dark germanium lenses, a little wider, glowing a dull amber.
 */
void goggles(inout Surf s, vec3 head, vec3 fh, vec3 rh, vec3 uh, float k, float down, float glow, float night, float px) {
  float th = step(1.5, glow);
  glow -= 2.0 * th;
  vec3 pivot = head + fh * 0.105 + uh * 0.082;
  Hit mount = ellipsoid(pivot, fh, rh, uh, vec3(0.026, 0.036, 0.02) * k, px);
  layHit(s, mount, KIT_BLACK, vec3(0.0), 0.6, 40.0);
  // Along the tubes: tipped up and back over the helmet's front (off), forward and a little down (on).
  vec3 dir = normalize(mix(uh * 0.55 - fh * 0.6, fh - uh * 0.22, down));
  vec3 from = pivot + mix(uh * 0.03, fh * 0.012 - uh * 0.058, down);
  vec3 emi = mix(vec3(0.14, 1.0, 0.32), vec3(0.8, 0.36, 0.1), th) * glow * (0.35 + 2.2 * night);
  for (int i = 0; i < 2 + LOOP_ZERO; i++) {
    float side = i == 0 ? 1.0 : -1.0;
    vec3 a = from + rh * (side * 0.033);
    vec3 b = a + dir * 0.082;
    Hit t = tube(a, b, 0.02 * k, 0.022 * k, px);
    float knurl = 0.85 + 0.15 * step(0.5, fract(t.s * 7.0));
    layHit(s, t, KIT_BLACK * knurl, vec3(0.0), 0.45, 34.0);
    // The objective: green-tinted glass, lit from within while it runs.
    Hit lens = sphere(b + dir * 0.006, (0.018 + 0.005 * th) * k, px);
    layHit(s, lens, mix(vec3(0.02, 0.06, 0.035), vec3(0.045, 0.03, 0.065), th), emi, 2.2, 160.0);
  }
}

/** A bandage's wrap round the forearm from the wrist (\`ha\`) toward the elbow (\`el\`), \`amount\` of it wound on. */
void wrapArm(inout Surf s, vec3 el, vec3 ha, float amount, float fallen, float px) {
  vec3 a = mix(ha, el, 0.12);
  vec3 b = mix(a, mix(ha, el, 0.7), amount);
  Hit h = tube(a, b, 0.056, 0.059, px);
  // Turns of gauze, and blood seeping through here and there.
  float turn = 0.86 + 0.14 * sin(h.s * 46.0 + atan(h.q.y, h.q.x) * 2.0);
  float stain = smoothstep(0.55, 0.85, vnoise(vec2(h.s * 9.0, atan(h.q.y, h.q.x) * 1.6) + 3.1));
  vec3 c = mix(GAUZE * turn, GAUZE_BLOOD, stain * 0.7);
  layHit(s, h, c * bodyAO(h.z, fallen), vec3(0.0), 0.05, 8.0);
}

/**
 * What an armour worn over the kit hides of it (client/rig/armour-draw.ts: the first packed float's 65536s): + 1, its
 * helmet or hood covers the head — the kit's headgear is not drawn; + 2, its back unit takes the pack's place.
 */
float hoodOf(float packed) { return floor(packed / 65536.0 + 1e-4); }

/**
 * The worn kit from its two packed floats (uP[2].z and uP[3].w; client/kit-worn.ts packKit): the first = mask × 255 +
 * 256 × goggles (0 none, else 1 + how far down × 254), the second = wrap × 255 + 256 × (glow × 255 + 256 × thermal) —
 * whole numbers, exact in a float. Returns (mask 0..1, goggles 0 or 1 + down, glow 0..1 — thermal's + 2 —, wrap 0..1).
 */
vec4 wornOf(vec2 packed) {
  // (65536 × what an armour hides of the kit over it: hoodOf.)
  float head = packed.x - 65536.0 * hoodOf(packed.x);
  float gz = floor(head / 256.0 + 1e-4);
  float gw = floor(packed.y / 256.0 + 1e-4);
  float mask = (head - gz * 256.0) / 255.0;
  float wrap = (packed.y - gw * 256.0) / 255.0;
  float th = step(255.5, gw);
  return vec4(mask, gz > 0.5 ? 1.0 + (gz - 1.0) / 254.0 : 0.0, (gw - 256.0 * th) / 255.0 + 2.0 * th, wrap);
}

/** Everything worn on the head (after the headgear: over it). */
void wornHead(inout Surf s, vec3 head, vec3 fh, vec3 rh, vec3 uh, float bob, float night, vec4 kit, float px) {
  float k = 1.0 + bob;
  if (kit.y > 0.5) goggles(s, head, fh, rh, uh, k, kit.y - 1.0, kit.z, night, px);
  if (kit.x > 0.01) gasMask(s, head, fh, rh, uh, k, kit.x, px);
}
`;
