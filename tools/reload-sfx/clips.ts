/**
 * The reload clips to generate (ElevenLabs Sound Effects, text → one short clip each): one physical event of a reload
 * per clip — the game plays it at the moment the animation does that event (tools/reload-sfx/sheet.ts), so a clip
 * must start on its transient (tools/reload-sfx/prepare.ts trims the lead-in) and hold one clear sound.
 */

export interface ClipSpec {
  readonly id: string;
  readonly prompt: string;
  /** Length to ask for (s). */
  readonly seconds: number;
}

/** Every prompt ends so: a dry close-miked foley take, one event, nothing else in it. */
const TAIL = "close-mic foley, dry studio recording, single event starting immediately, no music, no voice, no reverb";

const clip = (id: string, seconds: number, what: string): ClipSpec => ({ id, seconds, prompt: `${what}, ${TAIL}` });

export const CLIPS: readonly ClipSpec[] = [
  // -------------------------------------------------------------- shared handling
  clip("foley-start", 0.8, "a soldier tilting a rifle to reload: sling buckle and gear rattle, soft fabric rustle"),
  clip("foley-pouch", 0.7, "a tactical nylon pouch flap opened and a magazine drawn out, soft velcro rip and fabric slide"),

  // -------------------------------------------------------------- pistols
  clip("pistol-poly-mag-out", 0.6, "polymer pistol magazine release button click, the magazine sliding out of the grip, light plastic and steel"),
  clip("pistol-poly-mag-in", 0.5, "polymer pistol magazine slapped into the grip, crisp plastic click as it locks"),
  clip("pistol-poly-slide-back", 0.5, "polymer pistol slide pulled back to the rear stop, short metallic scrape ending in a click"),
  clip("pistol-poly-slide-release", 0.5, "polymer pistol slide snapping forward into battery, one sharp light metallic clack"),
  clip("pistol-steel-mag-out", 0.6, "all-steel pistol magazine release click, heavy steel magazine sliding out of the grip"),
  clip("pistol-steel-mag-in", 0.5, "steel pistol magazine seated hard into the grip, solid metallic clack"),
  clip("pistol-steel-slide-back", 0.5, "heavy steel pistol slide racked back against its spring, deep metallic scrape and stop"),
  clip("pistol-steel-slide-release", 0.5, "heavy steel pistol slide slamming forward into battery, sharp solid metal clack with a short ring"),

  // -------------------------------------------------------------- revolver
  clip("revolver-open", 0.6, "revolver cylinder latch pushed and the cylinder swung out on its crane, ratchety metal click and swing"),
  clip("revolver-eject", 0.7, "revolver ejector rod slapped, six empty brass cases sliding out of the cylinder together, metallic shuck"),
  clip("revolver-load", 0.6, "speedloader dropping six cartridges into a revolver cylinder, quick clustered brass clicks"),
  clip("revolver-close", 0.5, "revolver cylinder flicked shut and locking, one crisp heavy metallic snap"),

  // -------------------------------------------------------------- SMGs
  clip("smg-mag-out", 0.6, "submachine gun magazine release click, stamped steel magazine pulled out of the well"),
  clip("smg-mag-in", 0.5, "submachine gun magazine pushed into the well and locking, firm metallic click"),
  clip("smg-handle-back", 0.5, "submachine gun cocking handle yanked back and locked open, short light metallic clack"),
  clip("smg-handle-release", 0.5, "submachine gun bolt slapped forward, sharp light metallic slam with a spring twang"),
  clip("p90-mag-out", 0.6, "translucent polymer top-mounted magazine unlatched and lifted off a bullpup gun, plastic click and slide"),
  clip("p90-mag-in", 0.6, "long polymer magazine laid on top of a bullpup gun and pressed down until it latches, plastic snap"),

  // -------------------------------------------------------------- rifles
  clip("ar-mag-out", 0.6, "M4 rifle magazine release button click, aluminium magazine sliding out of the magwell"),
  clip("ar-mag-in", 0.5, "aluminium rifle magazine slammed into an M4 magwell, crisp latching click"),
  clip("ar-handle-back", 0.5, "M4 rifle charging handle pulled to the rear, bolt carrier hitting the stop, short metallic clack"),
  clip("ar-handle-release", 0.6, "M4 rifle bolt carrier released and slamming home, sharp metallic slam with a spring ring"),
  clip("ak-mag-out", 0.7, "AK-47 paddle release pressed and the steel magazine rocked forward out of the receiver, heavy rattle"),
  clip("ak-mag-in", 0.6, "AK-47 steel magazine hooked in front and rocked back into the receiver, loud clunky metallic latch"),
  clip("ak-handle-back", 0.5, "AK-47 side charging handle racked hard to the rear, loud rattly steel clack"),
  clip("ak-handle-release", 0.6, "AK-47 bolt carrier slamming forward, loud loose rattly steel slam"),
  clip("battle-mag-out", 0.6, "heavy steel battle rifle magazine released and pulled out of the magwell, solid metal click"),
  clip("battle-mag-in", 0.6, "heavy steel twenty round rifle magazine rocked into the magwell, deep solid latching clack"),
  clip("battle-handle-back", 0.5, "heavy roller-delayed rifle cocking lever pulled back and locked in its notch, solid steel clack"),
  clip("battle-handle-release", 0.6, "heavy rifle cocking lever slapped down, bolt slamming forward, loud deep metallic slam"),

  // -------------------------------------------------------------- bolt-action snipers
  clip("sniper-mag-out", 0.6, "bolt-action sniper rifle box magazine release click, steel magazine pulled out"),
  clip("sniper-mag-in", 0.5, "sniper rifle box magazine pushed into the stock until it latches, firm metallic click"),
  clip("bolt-up", 0.5, "bolt-action rifle bolt handle lifted, short dry metallic click as the lugs unlock"),
  clip("bolt-back", 0.5, "bolt-action rifle bolt drawn back to the rear stop, smooth metallic slide ending in a clack"),
  clip("bolt-forward", 0.5, "bolt-action rifle bolt pushed forward chambering a round, smooth metallic slide ending in a clack"),
  clip("bolt-down", 0.5, "bolt-action rifle bolt handle pressed down and locked, short solid metallic click"),

  // -------------------------------------------------------------- M1 Garand
  clip("garand-clip-in", 0.6, "M1 Garand en-bloc clip of eight rounds thumbed down into the receiver, steel clip clack"),
  clip("garand-oprod-back", 0.5, "M1 Garand operating rod handle pulled back, heavy steel clack"),
  clip("garand-oprod-release", 0.6, "M1 Garand bolt slamming forward, loud heavy steel slam with a short ring"),

  // -------------------------------------------------------------- shotguns
  clip("shell-insert", 0.5, "a 12 gauge shotgun shell thumbed into the tube magazine, plastic hull click past the shell latch"),
  clip("pump-back", 0.5, "pump-action shotgun fore-end racked back, chunky metallic clack"),
  clip("pump-forward", 0.5, "pump-action shotgun fore-end pushed forward closing the action, sharp chunky metallic clack"),

  // -------------------------------------------------------------- belt-fed machine guns
  clip("mg-cover-open", 0.7, "light machine gun feed cover latch released and the cover flipped up, heavy steel clack and spring"),
  clip("mg-box-off", 0.7, "a plastic ammunition box pulled off a light machine gun, belt links dragging and rattling"),
  clip("mg-box-on", 0.6, "a full ammunition box clipped onto a light machine gun, solid plastic and steel latch"),
  clip("mg-belt-lay", 0.8, "a linked ammunition belt laid into a machine gun feed tray, metallic link rattle"),
  clip("mg-cover-slam", 0.6, "light machine gun feed cover slammed shut and latched, loud heavy steel slam"),

  // -------------------------------------------------------------- minigun and the M2's cans
  clip("minigun-chute-unlatch", 0.7, "a minigun feed chute coupling unlatched from the delinker, heavy steel lever and clunk"),
  clip("ammo-can-off", 0.8, "a heavy steel ammunition can unclipped and lifted off a gun mount, deep metal clank and belt rattle"),
  clip("ammo-can-on", 0.7, "a full steel ammunition can set down hard and clamped onto a gun mount, heavy metal thunk"),
  clip("minigun-chute-latch", 0.6, "a minigun feed chute coupling snapped onto the delinker and locked, heavy steel latch clack"),
  clip("m2-cover-open", 0.7, "a .50 calibre heavy machine gun top cover unlatched and swung up, big heavy steel clank"),
  clip("m2-cover-slam", 0.7, "a .50 calibre heavy machine gun top cover slammed shut, very heavy steel slam"),
  clip("m2-handle-back", 0.6, "a .50 calibre heavy machine gun charging handle hauled back, very heavy steel clack"),
  clip("m2-handle-release", 0.7, "a .50 calibre heavy machine gun bolt slamming forward, massive steel slam with a ring"),

  // -------------------------------------------------------------- launchers
  clip("rpg-rocket-draw", 0.8, "an RPG rocket pulled out of a canvas backpack, canvas rustle and a metal tube bumping"),
  clip("rpg-rocket-slide", 0.6, "an RPG warhead's tail slid into the launcher tube, hollow steel scrape"),
  clip("rpg-rocket-seat", 0.5, "an RPG rocket seated in the launcher tube, hollow metallic thunk"),
  clip("rpg-hammer", 0.5, "a rocket launcher hammer thumbed back and cocked, heavy single steel click"),
  clip("m32-open", 0.7, "a revolver grenade launcher's big cylinder unlatched and swung open against its spring, heavy ratchet"),
  clip("m32-round-in", 0.5, "a 40 mm grenade round pushed into a launcher chamber, hollow metallic thunk"),
  clip("m32-close", 0.6, "a revolver grenade launcher's cylinder swung shut and latched, heavy metallic clack"),
  clip("crate-open", 0.8, "a wooden ammunition crate lid with steel latches flipped open, wood knock and latch clicks"),
  clip("crate-shells", 0.9, "two mortar shells laid into a wooden crate, heavy steel bodies knocking on wood"),
  clip("crate-close", 0.7, "a wooden ammunition crate lid dropped shut and latched, wood thump and steel latch"),

  // -------------------------------------------------------------- special items
  clip("can-lift", 0.7, "a half-full metal jerry can lifted off a belt hook, fuel sloshing inside"),
  clip("fuel-pour", 1.4, "fuel poured from a jerry can spout into a small tank, liquid glugging"),
  clip("can-stow", 0.6, "a metal jerry can hung back on a belt, hollow metal knock and a slosh"),
  clip("chainsaw-pull-start", 1.5, "a chainsaw starter cord ripped hard, the engine sputtering and catching to a rough idle"),
  clip("flame-valve-close", 0.7, "a flamethrower fuel valve wheel turned shut, metal squeak and a short gas hiss"),
  clip("flame-coupling-off", 0.7, "a high-pressure fuel hose coupling snapped off, metal clack and a short pressurised hiss"),
  clip("flame-coupling-on", 0.6, "a high-pressure fuel hose coupling pushed on and locked, solid metal snap"),
  clip("flame-valve-open", 0.8, "a flamethrower fuel valve opened with a clack, pressurised gas hiss and a small igniter click"),
  clip("taser-cart-off", 0.5, "a plastic taser cartridge squeezed at its release tabs and pulled off, light plastic click"),
  clip("taser-cart-on", 0.5, "a plastic taser cartridge pushed onto the front of a stun gun, crisp plastic snap"),
  clip("laser-cell-out", 0.7, "a glowing glass energy cell unclamped and lifted out of a sci-fi rifle, metal clamp click and an electric fizz"),
  clip("laser-cell-in", 0.7, "a glass energy cell pressed into a sci-fi rifle's clamps, metal snap and a rising electric hum"),
  clip("laser-charge", 0.8, "a sci-fi rifle charging lever pulled and released, metallic clack and a short rising electronic whine"),
  clip("sun-cell-out", 0.7, "a brass and crystal power cell unlatched and lifted from an ornate rifle, brass click and a soft glassy chime"),
  clip("sun-cell-in", 0.8, "a crystal power cell set into a brass rifle cradle and locked, brass clack and a warm shimmering chime"),
  clip("sun-charge", 0.8, "an ornate brass rifle lever pulled and released, brass clack and a warm rising tone"),
];
