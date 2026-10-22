/** Script-visible bundled recipes. Presentation looks live in client/looks/script-media.ts. */
import { Registry } from "../registry";
export const SCRIPT_SOUNDS = new Registry<{readonly id:string}>("script sound").add(
  {id:"pickup"},{id:"dryfire"},{id:"bounce"},{id:"explode"},{id:"scope"},{id:"toggle"},
);
export const SCRIPT_EFFECTS = new Registry<{readonly id:string}>("script effect").add(
  {id:"sparks"},{id:"smokePuff"},{id:"ring"},
);
