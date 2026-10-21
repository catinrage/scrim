/** Each infected silhouette has its own palette and body shape, independent of its team. */
import type { ActorLook } from "./actor-looks";
import { HOLLOW_SKINS } from "./nightfall/sides";
import { HEAD, TORSO, TASK_FORCE } from "../rig/skins";

const husk = HOLLOW_SKINS[0]!;
const hood = HOLLOW_SKINS[1]!;
const body=(id:string,name:string,cloth:[number,number,number],size:[number,number,number],head:typeof HEAD[keyof typeof HEAD]=HEAD.Skull,torso:typeof TORSO[keyof typeof TORSO]=TORSO.Ribs):ActorLook=>({
 id,color:cloth,sleeve:.85,skin:{...husk,id,name,cloth,torsoSize:size,head,torso,face:[.38,.43,.27],bones:torso===TORSO.Ribs,pants:[.09,.105,.09]},
});
export const DEADWATCH_ACTOR_LOOKS: readonly ActorLook[] = [
  { id: "infected-shambler", color: [0.32, 0.41, 0.26], sleeve: 0.9, skin: { ...husk, id: "infected-shambler", name: "Shambler", face: [0.3, 0.39, 0.25], pants: [0.11, 0.13, 0.1] } },
  { id: "infected-runner", color: [0.53, 0.24, 0.16], sleeve: 0.8, skin: { ...hood, id: "infected-runner", name: "Runner", cloth: [0.4, 0.12, 0.06], torsoSize: [0.12, 0.18, 0.24], face: [0.45, 0.32, 0.22] } },
  { id: "infected-brute", color: [0.27, 0.4, 0.3], sleeve: 1, skin: { ...husk, id: "infected-brute", name: "Brute", torsoSize: [0.23, 0.3, 0.34], cloth: [0.23, 0.3, 0.15], face: [0.3, 0.35, 0.2] } },
  { id: "infected-plated", color: [0.3, 0.38, 0.42], sleeve: 0.7, skin: { ...hood, id: "infected-plated", name: "Plated", head: HEAD.Helmet, torso: TORSO.Heavy, cloth: [0.13, 0.19, 0.22], vest: [0.15, 0.21, 0.25], face: [0.3, 0.39, 0.25], bones: false } },
  { id: "infected-reaper", color: [0.55, 0.15, 0.12], sleeve: 0.9, skin: { ...husk, id: "infected-reaper", name: "Reaper", torsoSize: [0.26, 0.32, 0.37], cloth: [0.35, 0.08, 0.06], face: [0.5, 0.23, 0.14], pants: [0.12, 0.055, 0.04] } },
  body("infected-crawler","Crawler",[.24,.25,.16],[.12,.12,.16]),
  body("infected-bloater","Bloater",[.4,.43,.16],[.3,.33,.39],HEAD.Hood,TORSO.Parka),
  body("infected-stalker","Stalker",[.08,.13,.16],[.13,.18,.24],HEAD.Balaclava,TORSO.Sneak),
  body("infected-gunner","Gunner",[.29,.24,.16],[.18,.23,.29],HEAD.Helmet,TORSO.Carrier),
  body("infected-bomber","Bomb carrier",[.48,.19,.055],[.21,.24,.29],HEAD.Hood,TORSO.Heavy),
  body("infected-scorched","Scorched",[.12,.105,.08],[.2,.26,.32],HEAD.Visor,TORSO.Heavy),
  body("infected-herald","Herald",[.3,.12,.32],[.19,.24,.33],HEAD.Hood,TORSO.Parka),
  body("infected-parasite","Leech",[.38,.07,.09],[.12,.17,.25]),
  body("infected-marksman","Deadeye husk",[.28,.3,.18],[.16,.21,.29],HEAD.Hood,TORSO.Bandolier),
  body("infected-wraith","Wraith",[.065,.09,.16],[.115,.17,.25],HEAD.Balaclava,TORSO.Sneak),
  body("infected-juggernaut","Juggernaut",[.17,.22,.24],[.29,.32,.39],HEAD.Visor,TORSO.Heavy),
  body("infected-broodmother","Broodmother",[.35,.39,.12],[.32,.34,.42],HEAD.Hood,TORSO.Parka),
  body("infected-revenant","Storm revenant",[.14,.28,.4],[.26,.31,.39]),
  body("infected-mother","Crimson mother",[.48,.065,.1],[.34,.35,.44],HEAD.Hood,TORSO.Parka),
 {id:"deadwatch-operative",color:[.32,.48,.52],sleeve:.8,skin:{...TASK_FORCE[0]!,id:"deadwatch-operative",name:"Operative",cloth:[.08,.16,.18],vest:[.13,.15,.17],strap:[.26,.21,.12]}},
];
