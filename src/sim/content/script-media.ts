/** Script-visible bundled recipes. Presentation looks live in client/looks/script-media.ts. */
import { Registry } from "../registry";
export const SCRIPT_SOUNDS = new Registry<{readonly id:string}>("script sound").add(
  {id:"pickup"},{id:"dryfire"},{id:"bounce"},{id:"explode"},{id:"scope"},{id:"toggle"},
  // appended (hero games: an ability's own sound, from the game's cues)
  {id:"warp"},{id:"charge"},{id:"gust"},{id:"thunder"},{id:"frost"},{id:"ignite"},{id:"flare"},{id:"bell"},
  {id:"scream"},{id:"hedge"},{id:"sun"},{id:"dark"},{id:"veil"},{id:"leech"},{id:"armour"},{id:"raise"},
  {id:"meteor"},{id:"call"},{id:"field"},{id:"taser"},{id:"water"},{id:"shatter"},{id:"sting"},{id:"boom"},
);
export const SCRIPT_EFFECTS = new Registry<{readonly id:string}>("script effect").add(
  {id:"sparks"},{id:"smokePuff"},{id:"ring"},
  // appended (hero games: ability recipes in a colour of the script's choosing; client/looks/script-media.ts)
  {id:"burst"},{id:"blink"},{id:"shockwave"},{id:"motes"},{id:"aura"},{id:"shield"},{id:"embers"},{id:"trail"},
  {id:"beam"},{id:"telegraph"},{id:"sigil"},
);
