/**
 * What the world+light systems drew last frame, for __scrim.ext.world.stats()
 * (the shot scenarios log it as frame stats). Each system writes its fields.
 */
export const worldStats = {
  /** Prop entities drawn. */
  props: 0,
  /** Sun-shadow casters in the frame block. */
  casters: 0,
  /** Lamp lights requested (before the FrameBuilder's budget). */
  lamps: 0,
  /** Eye adaptation: the exposure in use. */
  exposure: 1,
  /** Dust motes and moths alive. */
  motes: 0,
  moths: 0,
  /** The fog-of-war eye the GPU's row 0 was built from. */
  eyeX: 0,
  eyeY: 0,
  /** The eye's height (m): EYE_HEIGHT standing, lower crouched (the crouch round). */
  eyeZ: 1.6,
};
