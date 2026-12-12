/**
 * The model materials (P7b): how a part's surface looks — colour (linear
 * RGB), highlight, finish (brushed metal, polymer stipple, wood grain, paint
 * that chips at its edges, rubber, glass with a glint, a glow), edge wear
 * and what it wears to. They ride in the model atlas's row 0
 * (render/model-atlas.ts), so a material is data too.
 *
 * APPEND ONLY: a part names its material by id, the atlas by index. A model
 * that needs a material of its own gets one: how to add it, and how many the
 * atlas holds (thousands), is README.md here.
 */
import type { MaterialDef } from "./model-types";

const rgb = (r: number, g: number, b: number): readonly [number, number, number] => [r, g, b];
const NONE = rgb(0, 0, 0);

function mat(id: string, albedo: readonly [number, number, number], o: Partial<Omit<MaterialDef, "id" | "albedo">> = {}): MaterialDef {
  return {
    id,
    albedo,
    spec: o.spec ?? 0.3,
    gloss: o.gloss ?? 20,
    finish: o.finish ?? "plain",
    wear: o.wear ?? 0,
    wearTo: o.wearTo ?? albedo,
    glow: o.glow ?? NONE,
    grain: o.grain ?? 0,
    // A clear material keeps its see-through share (polycarbonate, a rotor's blur).
    ...(o.clear !== undefined ? { clear: o.clear } : {}),
  };
}

export const MATERIAL_DEFS: readonly MaterialDef[] = [
  // Blued / parkerised steel: barrels, bolts, a pump's receiver. Brushed along the part, worn bright at the edges.
  mat("gunmetal", rgb(0.07, 0.075, 0.085), { spec: 0.55, gloss: 48, finish: "metal", wear: 0.55, wearTo: rgb(0.34, 0.35, 0.37), grain: 320 }),
  // Bare steel: a spoon, a pin, a bolt knob, a blade.
  mat("steel", rgb(0.42, 0.44, 0.47), { spec: 1.0, gloss: 90, finish: "metal", wear: 0.25, wearTo: rgb(0.7, 0.72, 0.75), grain: 420 }),
  // Black anodised aluminium: receivers, rails, scopes.
  mat("black", rgb(0.034, 0.036, 0.04), { spec: 0.22, gloss: 20, finish: "metal", wear: 0.45, wearTo: rgb(0.24, 0.25, 0.27), grain: 260 }),
  // Moulded polymer: stocks, grips, handguards, magazines.
  mat("polymer", rgb(0.045, 0.045, 0.048), { spec: 0.12, gloss: 10, finish: "polymer", wear: 0.18, wearTo: rgb(0.1, 0.1, 0.1) }),
  mat("tan", rgb(0.36, 0.28, 0.17), { spec: 0.14, gloss: 11, finish: "polymer", wear: 0.22, wearTo: rgb(0.5, 0.42, 0.3) }),
  mat("olive", rgb(0.15, 0.18, 0.09), { spec: 0.14, gloss: 11, finish: "polymer", wear: 0.22, wearTo: rgb(0.26, 0.29, 0.18) }),
  mat("grey", rgb(0.16, 0.165, 0.17), { spec: 0.14, gloss: 11, finish: "polymer", wear: 0.2, wearTo: rgb(0.26, 0.26, 0.27) }),
  // Oiled walnut, the grain along the part.
  mat("wood", rgb(0.3, 0.14, 0.055), { spec: 0.35, gloss: 26, finish: "wood", wear: 0.25, wearTo: rgb(0.46, 0.26, 0.12), grain: 55 }),
  mat("brass", rgb(0.5, 0.36, 0.12), { spec: 1.0, gloss: 70, finish: "metal", wear: 0.2, wearTo: rgb(0.7, 0.55, 0.25), grain: 500 }),
  // Painted steel that chips to bare metal at its edges: grenade bodies, later hulls.
  mat("paint-olive", rgb(0.2, 0.235, 0.12), { spec: 0.25, gloss: 20, finish: "paint", wear: 0.6, wearTo: rgb(0.42, 0.43, 0.44) }),
  mat("paint-grey", rgb(0.46, 0.48, 0.5), { spec: 0.65, gloss: 45, finish: "paint", wear: 0.45, wearTo: rgb(0.7, 0.71, 0.73) }),
  mat("paint-green", rgb(0.2, 0.24, 0.19), { spec: 0.25, gloss: 20, finish: "paint", wear: 0.55, wearTo: rgb(0.42, 0.43, 0.44) }),
  mat("paint-cream", rgb(0.72, 0.67, 0.5), { spec: 0.3, gloss: 24, finish: "paint", wear: 0.4, wearTo: rgb(0.42, 0.43, 0.44) }),
  mat("paint-yellow", rgb(0.66, 0.52, 0.12), { spec: 0.3, gloss: 24, finish: "paint", wear: 0.4, wearTo: rgb(0.42, 0.43, 0.44) }),
  mat("paint-sand", rgb(0.45, 0.37, 0.24), { spec: 0.3, gloss: 22, finish: "paint", wear: 0.5, wearTo: rgb(0.36, 0.36, 0.37) }),
  mat("paint-black", rgb(0.03, 0.03, 0.032), { spec: 0.4, gloss: 30, finish: "paint", wear: 0.5, wearTo: rgb(0.36, 0.37, 0.39) }),
  mat("rubber", rgb(0.025, 0.025, 0.026), { spec: 0.05, gloss: 6, finish: "rubber" }),
  // Coated optics: dark, a sharp highlight and the coating's tint.
  mat("glass", rgb(0.02, 0.028, 0.035), { spec: 2.2, gloss: 160, finish: "glass", glow: rgb(0.09, 0.06, 0.16) }),
  // A red-dot emitter or its reflected dot.
  mat("lens-red", rgb(0.08, 0.01, 0.01), { spec: 1.5, gloss: 120, finish: "emissive", glow: rgb(0.9, 0.08, 0.05) }),
  // A weapon light's lens: glows while the light is on (anim "light").
  mat("light", rgb(0.8, 0.8, 0.8), { spec: 0.5, gloss: 20, finish: "glass", glow: rgb(3.0, 2.8, 2.2) }),
  mat("glow-red", rgb(0.3, 0.02, 0.02), { spec: 0.5, gloss: 30, finish: "emissive", glow: rgb(2.4, 0.15, 0.08) }),
  mat("glow-green", rgb(0.02, 0.25, 0.05), { spec: 0.5, gloss: 30, finish: "emissive", glow: rgb(0.2, 2.2, 0.35) }),
  mat("glow-amber", rgb(0.3, 0.18, 0.02), { spec: 0.5, gloss: 30, finish: "emissive", glow: rgb(2.6, 1.3, 0.2) }),
  // Leather and canvas (slings, wraps, the knife's grip), dark and matte.
  mat("leather", rgb(0.12, 0.065, 0.035), { spec: 0.15, gloss: 12, finish: "polymer", wear: 0.3, wearTo: rgb(0.2, 0.12, 0.07) }),
  // appended (the Phase 3 snipers): a deep forest-green polymer (a sniper's stock), and parkerised steel — matte,
  // a little green-grey, worn silver at the edges (a stamped receiver, a cocking tube).
  mat("forest", rgb(0.05, 0.092, 0.055), { spec: 0.16, gloss: 12, finish: "polymer", wear: 0.24, wearTo: rgb(0.12, 0.17, 0.11) }),
  mat("parkerized", rgb(0.085, 0.09, 0.085), { spec: 0.28, gloss: 18, finish: "metal", wear: 0.4, wearTo: rgb(0.3, 0.31, 0.32), grain: 180 }),
  // (the Phase 3 shotguns) a shotgun shell's red plastic hull.
  mat("hull-red", rgb(0.42, 0.045, 0.035), { spec: 0.3, gloss: 22, finish: "polymer", wear: 0.15, wearTo: rgb(0.55, 0.12, 0.08) }),
  // (the Phase 3 rifles)
  // Translucent polymer magazines (SIG, Steyr): glossy, a little light held inside them.
  mat("amber", rgb(0.4, 0.19, 0.045), { spec: 0.9, gloss: 55, finish: "polymer", wear: 0.12, wearTo: rgb(0.55, 0.32, 0.1), glow: rgb(0.05, 0.018, 0.002) }),
  mat("smoke", rgb(0.06, 0.065, 0.072), { spec: 0.22, gloss: 26, finish: "polymer", wear: 0.1, wearTo: rgb(0.13, 0.14, 0.15), glow: rgb(0.008, 0.009, 0.011) }),
  // Olive-drab polymer, greyer than "olive" (the Steyr AUG's).
  mat("od-green", rgb(0.13, 0.155, 0.11), { spec: 0.16, gloss: 12, finish: "polymer", wear: 0.2, wearTo: rgb(0.24, 0.27, 0.2) }),
  // Pale sand polymer (a desert-finish shell: the F2000).
  mat("sand", rgb(0.33, 0.29, 0.205), { spec: 0.16, gloss: 12, finish: "polymer", wear: 0.18, wearTo: rgb(0.46, 0.41, 0.31) }),
  // (the portal gun) glossy white ceramic — a lab device's shell, faintly grey where its edges wear; and the energy
  // of each end of a pair, glowing: portal blue, portal orange.
  mat("ceramic", rgb(0.74, 0.76, 0.78), { spec: 0.75, gloss: 55, finish: "paint", wear: 0.22, wearTo: rgb(0.46, 0.48, 0.5) }),
  mat("glow-portal-blue", rgb(0.03, 0.12, 0.3), { spec: 0.6, gloss: 40, finish: "emissive", glow: rgb(0.3, 1.25, 3.4) }),
  mat("glow-portal-orange", rgb(0.3, 0.1, 0.02), { spec: 0.6, gloss: 40, finish: "emissive", glow: rgb(3.4, 1.05, 0.12) }),
  // (the Phase 5 launchers)
  // Varnished birch, orange-brown under a glossy coat, worn pale at the edges: an RPG-7's heat shields.
  mat("birch", rgb(0.44, 0.2, 0.07), { spec: 0.6, gloss: 42, finish: "wood", wear: 0.3, wearTo: rgb(0.62, 0.4, 0.2), grain: 70 }),
  // Moulded bakelite, a deep red-brown with a dull shine: the Soviet pistol grips.
  mat("bakelite", rgb(0.12, 0.04, 0.025), { spec: 0.45, gloss: 30, finish: "polymer", wear: 0.2, wearTo: rgb(0.22, 0.1, 0.06) }),
  // (Phase 6: equipment) gauze and field dressings — soft, matte, off-white; a medkit's red case and its white cross; a
  // gas mask's grey-olive rubber face piece; night vision's lens, a faint green phosphor glow in it.
  mat("cloth", rgb(0.74, 0.72, 0.66), { spec: 0.04, gloss: 5, finish: "polymer", wear: 0.2, wearTo: rgb(0.6, 0.56, 0.48) }),
  mat("paint-red", rgb(0.48, 0.045, 0.035), { spec: 0.35, gloss: 26, finish: "paint", wear: 0.35, wearTo: rgb(0.62, 0.3, 0.26) }),
  mat("paint-white", rgb(0.78, 0.78, 0.76), { spec: 0.3, gloss: 24, finish: "paint", wear: 0.25, wearTo: rgb(0.55, 0.55, 0.54) }),
  mat("rubber-mask", rgb(0.06, 0.068, 0.058), { spec: 0.12, gloss: 9, finish: "rubber", wear: 0.15, wearTo: rgb(0.12, 0.13, 0.11) }),
  mat("lens-nv", rgb(0.02, 0.05, 0.03), { spec: 1.8, gloss: 140, finish: "glass", glow: rgb(0.05, 0.4, 0.12) }),
  // (Phase 4: melee, client/looks/melee/) A machete's blackened carbon-steel flat — dark, a dull sheen, worn silver
  // at its edges; a chainsaw's orange housing (tough paint that chips to grey plastic); a saw chain's steel, dark with
  // bright cutters; clear polycarbonate (a riot shield: see-through, glinting, a cool tint), and a clearer window;
  // stencil white; a crack's frosted white (a jerry can's red enamel is the medkit's paint-red).
  mat("blade-black", rgb(0.045, 0.046, 0.05), { spec: 0.3, gloss: 16, finish: "paint", wear: 0.55, wearTo: rgb(0.5, 0.51, 0.53) }),
  mat("saw-orange", rgb(0.78, 0.23, 0.035), { spec: 0.45, gloss: 32, finish: "paint", wear: 0.3, wearTo: rgb(0.22, 0.2, 0.19) }),
  mat("chain", rgb(0.1, 0.1, 0.11), { spec: 1.1, gloss: 70, finish: "metal", wear: 0.7, wearTo: rgb(0.7, 0.71, 0.74), grain: 400 }),
  mat("polycarb", rgb(0.66, 0.76, 0.84), { spec: 1.9, gloss: 150, finish: "glass", glow: rgb(0.07, 0.09, 0.12), clear: 0.64 }),
  mat("polycarb-window", rgb(0.46, 0.56, 0.62), { spec: 2.2, gloss: 180, finish: "glass", glow: rgb(0.03, 0.04, 0.05), clear: 0.9 }),
  mat("stencil", rgb(0.86, 0.87, 0.85), { spec: 0.25, gloss: 18, finish: "paint", wear: 0.35, wearTo: rgb(0.55, 0.6, 0.64) }),
  mat("crack", rgb(0.94, 0.97, 1.0), { spec: 1.2, gloss: 90, finish: "glass", glow: rgb(0.14, 0.15, 0.17), clear: 0.12 }),
  // (Phase 4: the laser rifle, client/looks/laser/) A sci-fi rifle's shell: graphite composite, dark blue-grey with a
  // satin sheen, worn to a paler grey at its edges; the beam's emerald — its lens, coils and conduits glowing —; and its
  // energy cell, a thick glass tube with the charge glowing green inside.
  mat("graphite", rgb(0.055, 0.06, 0.068), { spec: 0.62, gloss: 44, finish: "paint", wear: 0.35, wearTo: rgb(0.3, 0.32, 0.35) }),
  mat("glow-laser", rgb(0.02, 0.3, 0.08), { spec: 0.6, gloss: 40, finish: "emissive", glow: rgb(0.45, 3.4, 0.75) }),
  mat("laser-cell", rgb(0.03, 0.16, 0.06), { spec: 1.8, gloss: 130, finish: "glass", glow: rgb(0.14, 1.3, 0.3) }),
  // (Phase 7: the drone, client/looks/drone/) A rotor's blur — its blades turning faster than the eye: a dark, faint
  // disc —, the blades ghosted over it (and the tip path, a shade deeper); a lit screen (a controller's, the station's
  // laptop), cool blue-grey. (Its arms are the laser's graphite; its strobe a weapon light's lens.)
  mat("rotor-blur", rgb(0.05, 0.052, 0.056), { spec: 0.35, gloss: 30, finish: "plain", clear: 0.82 }),
  mat("rotor-blade", rgb(0.045, 0.046, 0.05), { spec: 0.6, gloss: 44, finish: "polymer", clear: 0.45 }),
  mat("screen", rgb(0.02, 0.03, 0.04), { spec: 1.4, gloss: 120, finish: "emissive", glow: rgb(0.2, 0.42, 0.55) }),
  // (Phase 8: the vehicles, client/looks/vehicles/) Body paint in the draw's colour (a livery — a pickup's faded blue,
  // white or red, a technical's tan): near white, so the draw's colour is the paint's; it chips to primer grey.
  mat("livery", rgb(0.94, 0.94, 0.94), { spec: 0.45, gloss: 32, finish: "livery", wear: 0.3, wearTo: rgb(0.36, 0.35, 0.33) }),
  // A car's windows: dark tinted glass, a hard glint of the sky. (Its bright steel is "steel", its headlamps "light",
  // its tail lamps "glow-red" — lit by the part's anim: light, brake.)
  mat("auto-glass", rgb(0.02, 0.026, 0.032), { spec: 2.4, gloss: 190, finish: "glass", grain: 74, glow: rgb(0.07, 0.09, 0.12) }),
  // (Arcana, nature and death: client/looks/arcana/nature-models.ts — the atlas holds thousands now)
  // A scroll's parchment — matte, a warm cream browned at its edges — and the ink on it; a meteor's crust, a dark
  // rough rock, paler where its edges have broken.
  mat("parchment", rgb(0.76, 0.68, 0.48), { spec: 0.05, gloss: 6, finish: "plain", wear: 0.35, wearTo: rgb(0.5, 0.4, 0.24) }),
  mat("ink", rgb(0.03, 0.024, 0.03), { spec: 0.12, gloss: 10, finish: "plain" }),
  mat("magma-rock", rgb(0.04, 0.032, 0.03), { spec: 0.1, gloss: 8, finish: "plain", wear: 0.45, wearTo: rgb(0.17, 0.11, 0.08) }),
  // A blade that drinks: steel gone the deep red of old blood, polished, worn to a raw red at its edges; and the
  // blood alight in its fuller and its stone.
  mat("blood-steel", rgb(0.2, 0.03, 0.038), { spec: 1.1, gloss: 70, finish: "metal", wear: 0.5, wearTo: rgb(0.62, 0.14, 0.13), grain: 380 }),
  mat("glow-blood", rgb(0.28, 0.012, 0.02), { spec: 0.6, gloss: 40, finish: "emissive", glow: rgb(3.0, 0.1, 0.12) }),
  // A ward that reflects: silvered glass — a hard, cool sheen, the sky in it —, the gilt of its frame, brighter and
  // yellower than brass, and the moonlight in its eye.
  mat("mirror", rgb(0.6, 0.69, 0.78), { spec: 2.8, gloss: 210, finish: "glass", glow: rgb(0.3, 0.4, 0.54) }),
  mat("gilt", rgb(0.62, 0.43, 0.12), { spec: 1.3, gloss: 85, finish: "metal", wear: 0.25, wearTo: rgb(0.86, 0.68, 0.3), grain: 520 }),
  mat("glow-ward", rgb(0.1, 0.16, 0.32), { spec: 0.6, gloss: 40, finish: "emissive", glow: rgb(0.5, 0.95, 2.2) }),
  // (Buildings, batch 3 — walls and ground: client/looks/buildings/) A sandbag's burlap in the tones the level's own
  // sandbags have as the scene draws them (its creases' dust and shade taken off the level's colours: a model's bag
  // is lit whole) — matte, a coarse weave —, an olive army bag among them, and the sand that runs out of a torn one.
  mat("burlap", rgb(0.45, 0.375, 0.255), { spec: 0.03, gloss: 5, finish: "plain", wear: 0.35, wearTo: rgb(0.33, 0.265, 0.18), grain: 90 }),
  mat("burlap-pale", rgb(0.555, 0.47, 0.335), { spec: 0.03, gloss: 5, finish: "plain", wear: 0.35, wearTo: rgb(0.4, 0.33, 0.225), grain: 90 }),
  mat("burlap-olive", rgb(0.34, 0.35, 0.24), { spec: 0.03, gloss: 5, finish: "plain", wear: 0.3, wearTo: rgb(0.25, 0.25, 0.175), grain: 90 }),
  mat("burlap-torn", rgb(0.24, 0.19, 0.125), { spec: 0.02, gloss: 4, finish: "plain" }),
  mat("loose-sand", rgb(0.62, 0.5, 0.33), { spec: 0.02, gloss: 4, finish: "plain", wear: 0.5, wearTo: rgb(0.7, 0.58, 0.4) }),
  // Cast concrete as the level's T-walls are — a warm grey, chipped pale at its edges —, a broken face of it (darker,
  // the aggregate showing), and reinforcing bar: ribbed steel gone to rust.
  mat("concrete", rgb(0.6, 0.58, 0.54), { spec: 0.06, gloss: 16, finish: "plain", wear: 0.4, wearTo: rgb(0.74, 0.72, 0.68) }),
  mat("concrete-broken", rgb(0.4, 0.38, 0.35), { spec: 0.04, gloss: 8, finish: "plain", wear: 0.6, wearTo: rgb(0.62, 0.6, 0.56) }),
  mat("rebar", rgb(0.3, 0.14, 0.07), { spec: 0.35, gloss: 20, finish: "metal", wear: 0.5, wearTo: rgb(0.46, 0.27, 0.16), grain: 240 }),
  // A gate's plate: galvanised steel sheet, duller and paler than bare steel; and the black and yellow of its
  // warning stripes is "paint-black" and "paint-yellow".
  mat("galvanised", rgb(0.5, 0.52, 0.53), { spec: 0.5, gloss: 34, finish: "metal", wear: 0.35, wearTo: rgb(0.42, 0.25, 0.13), grain: 150 }),
  // Site timber, rough sawn and left in the sun: a pale grey-brown board, and the darker heartwood of a post.
  mat("timber", rgb(0.47, 0.37, 0.24), { spec: 0.08, gloss: 8, finish: "wood", wear: 0.35, wearTo: rgb(0.62, 0.52, 0.38), grain: 38 }),
  mat("timber-dark", rgb(0.3, 0.215, 0.13), { spec: 0.08, gloss: 8, finish: "wood", wear: 0.35, wearTo: rgb(0.47, 0.37, 0.25), grain: 34 }),
  // A wand of the dead: old ivory — bone gone yellow, matte, paler where hands have worn it —, and the light that
  // burns in its skull's eyes.
  mat("ivory", rgb(0.6, 0.55, 0.4), { spec: 0.22, gloss: 18, finish: "plain", wear: 0.3, wearTo: rgb(0.78, 0.75, 0.62) }),
  mat("glow-soul", rgb(0.03, 0.3, 0.1), { spec: 0.6, gloss: 40, finish: "emissive", glow: rgb(0.45, 3.0, 1.1) }),
  // A seed of thorn: its husk — dark, woody, rough, paler where it has rubbed —, the thorns on it, pale and hard,
  // and the green shoot splitting it.
  mat("husk", rgb(0.085, 0.05, 0.028), { spec: 0.12, gloss: 10, finish: "wood", wear: 0.35, wearTo: rgb(0.2, 0.13, 0.07), grain: 90 }),
  mat("thorn", rgb(0.5, 0.42, 0.26), { spec: 0.5, gloss: 40, finish: "plain", wear: 0.2, wearTo: rgb(0.7, 0.62, 0.42) }),
  mat("sprout", rgb(0.1, 0.3, 0.05), { spec: 0.35, gloss: 28, finish: "polymer", glow: rgb(0.02, 0.09, 0.01) }),
  mat("paint-blue", rgb(0.07, 0.22, 0.44), { spec: 0.35, gloss: 28, finish: "paint", wear: 0.3, wearTo: rgb(0.4, 0.48, 0.6) }),
];
