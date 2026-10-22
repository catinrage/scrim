/** Menu/server identity only. Every Wildcard rule is implemented through the public scripting SDK. */
import { TDM } from "./mode-tdm";
import type { GameModeDef } from "./modes";
import type { MatchState } from "./match";
export const WILDCARD_MODE: GameModeDef<MatchState> = {
  ...TDM, id: "wildcard", name: "Wildcard", map: "wildcard", bots: [7, 8], bombs: false,
  options: { scoreLimit: 0, timeLimit: 0, intermission: 4 }, tools: false,
  rules: { infiniteAmmo: true, noReloads: false, friendlyFire: false, armour: false, fogOfWar: false,
    playAfterEnd: true, freeCamera: true, spectate: 0, building: false, vehicles: false, tools: false, regen: false },
};
