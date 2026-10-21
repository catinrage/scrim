/** Shared by the construction menu and authority: omitted plans cannot be placed with a forged command. */
import type { SimState } from "../state";
import { modeOf } from "../teams/modes";
export function allowedBuilding(ctx:{readonly state:Pick<SimState,"mode">},id:string):boolean{
 const palette=modeOf(ctx).buildings;
 return palette===undefined||palette.includes(id);
}
