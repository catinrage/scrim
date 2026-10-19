/** One authoritative treatment channel: an eligible owner first, then the ally with the lowest current HP. */
import type {SimContext} from '../context';
import {heal} from '../damage/heal';
import {calmFor} from '../damage/regen';
import {viewerSeesPoint,type Viewer} from '../perception/viewer';
import {hpMax} from '../scripts/tune';
import {chestHeight} from '../stance';
import type {Soldier} from '../state';
import {hostile} from '../teams/teams';
import {TICK_DT} from '../types';
import {skyClear} from './sky';
import type {DroneDef,DroneEntity} from './types';

export function healEscort(ctx:SimContext,e:DroneEntity,def:DroneDef,owner:Soldier,eye:Viewer):void{
 const role=def.escort!;
 const eligible=(s:Soldier):boolean=>s.alive&&!s.hidden&&!hostile(ctx.state,owner,s)&&s.hp<hpMax(s)&&
  calmFor(ctx,s)>=(role.healDelay??0)&&viewerSeesPoint(ctx,eye,s.x,s.y,s.lift+chestHeight(s))&&
  skyClear(ctx.map,ctx.world.sightBlockers(),e.x,e.y,e.z,s.x,s.y,s.lift+chestHeight(s));
 let patient:Soldier|null=eligible(owner)?owner:null;
 if(!patient)for(const s of ctx.state.soldiers){
  if(!eligible(s))continue;
  if(!patient||s.hp<patient.hp||(s.hp===patient.hp&&s.id<patient.id))patient=s;
 }
 e.spotIn=Math.max(0,e.spotIn-TICK_DT);
 if(!patient)return;
 e.healTarget=patient.id;
 if(e.spotIn>0)return;
 e.spotIn=.5;
 heal(ctx,patient.id,role.heal!,role.kit);
}
