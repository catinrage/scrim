/**
 * Sound through the portals (the portal gun): the rule is the sim's (sim/portals/hearing.ts) — a server's interest
 * filter asks it too, so what is sent to be heard and what is played agree. The director plays a cue behind the near
 * end's face when that way is shorter than the direct one, or the direct one is walled off (audio/director.ts).
 */
export { heardThrough } from "../sim/portals/hearing";
