/** Compact silhouettes of the autonomous airframes for item lists and the feed. */
import type { IconDef } from "../types";
const circle = (x: number, y: number, r: number, reverse = false) => `M${x} ${y-r}a${r} ${r} 0 1 ${reverse ? 0 : 1} 0 ${r*2}a${r} ${r} 0 1 ${reverse ? 0 : 1} 0 ${-r*2}Z`;
export const ESCORT_ICONS: readonly IconDef[] = [
  { id: "assault-drone", path: `M18 6L49 10L18 14L25 10ZM17 5L34 9L16 7ZM17 15L34 11L16 13ZM38 7H56V8H38ZM38 12H56V13H38Z${circle(14,5,4)}${circle(14,5,2.3,true)}${circle(14,15,4)}${circle(14,15,2.3,true)}` },
  { id: "heavy-drone", path: `M16 5H40L45 8V12L40 15H16ZM39 8H59V12H39ZM10 1H40V4H10ZM10 16H40V19H10Z${circle(14,10,2,true)}` },
  { id: "medic-drone", path: `${circle(32,10,6.5)}${circle(21,10,3.5)}${circle(39,4,3)}${circle(39,16,3)}M21 9H27V11H21ZM31 6H33V9H36V11H33V14H31V11H28V9H31Z` },
  { id: "scout-drone", path: `M9 7L60 10L9 13L20 10ZM17 7L33 9L25 1ZM17 13L33 11L25 19Z${circle(12,10,5)}${circle(12,10,3.1,true)}` },
  { id: "shield-drone", path: `${circle(32,10,9)}${circle(32,10,6.8,true)}${circle(32,10,3.4)}M23 9H29V11H23ZM35 9H41V11H35ZM31 1H33V7H31ZM31 13H33V19H31Z` },
];
