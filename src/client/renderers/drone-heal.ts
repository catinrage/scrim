/** A mint treatment filament, two winding wisps and travelling motes join the real server-selected endpoints. */
import {DRONES} from "../../sim/content";
import type {DroneEntity} from "../../sim/drone/types";
import type {Known} from "../../sim/known";
import {chestHeight} from "../../sim/stance";
import type {DrawLists} from "../frame-builder";
import type {Pose} from "../interpolate";
import {seenByLocal} from "../seen";
import type {ClientContext,FrameInfo} from "../system";
import {droneGlow} from "./drone-airframe";

export const MEDIC_LINK_ORDER=6.42;
const MINT=[.13,2.4,.62]as const;
const THREAD=[.32,1.8,.68]as const;
const patientPose:Pose={x:0,y:0,z:0,angle:0};
interface Point{x:number;y:number;z:number}
const point:Point={x:0,y:0,z:0};
const source:Point={x:0,y:0,z:0},end:Point={x:0,y:0,z:0};
const TAU=Math.PI*2;

/** One bowed spatial curve; endpoint envelope keeps the braids anchored while their middle twists. */
function sample(t:number,time:number,lane:number,out:Point):Point{
 const dx=end.x-source.x,dy=end.y-source.y,length=Math.max(.01,Math.hypot(dx,dy));
 const nx=-dy/length,ny=dx/length,envelope=Math.sin(Math.PI*t);
 const bend=envelope*(.55+Math.min(4,length)*.08),phase=t*TAU*1.7-time*2.1;
 const spiral=lane*envelope*.1;
 const offset=bend+Math.cos(phase)*spiral;
 out.x=source.x+dx*t+nx*offset;
 out.y=source.y+dy*t+ny*offset;
 out.z=source.z+(end.z-source.z)*t+envelope*.2+Math.sin(phase)*spiral;
 return out;
}

export function drawMedicLink(ctx:ClientContext,frame:FrameInfo,e:Known<DroneEntity>,pose:Pose,out:DrawLists):void{
 if(e.mode!=="fly"||e.healTarget===undefined||!DRONES.get(e.def).escort?.heal)return;
 const patient=ctx.sim.soldier(e.healTarget);
 if(!patient?.alive||patient.hidden||!seenByLocal(ctx,patient))return;
 frame.interp.pose(patient.id,patient.x,patient.y,patient.crouch,patient.aim,frame.alpha,patientPose);
 source.x=pose.x;source.y=pose.y;source.z=pose.z-.18;
 end.x=patientPose.x;end.y=patientPose.y;end.z=patient.lift+chestHeight(patient);
 const time=frame.time+e.id*.173;
 const pieces=48;
 for(let i=0;i<=pieces;i++){
  const t=i/pieces;sample(t,time,0,point);
  if(ctx.visibility.enabled&&!ctx.visibility.canSee(point.x,point.y,point.z))continue;
  const pulse=Math.pow(Math.max(0,Math.cos((t-time*.42)*TAU*3)),8);
  // This is part of the scene at its own height: walls and overhead geometry still occlude the light.
  droneGlow(out,point.x,point.y,point.z,MINT,.22,.22+pulse*.22,1.6,false,1,MEDIC_LINK_ORDER);
  if(i%2===0)for(const lane of[-1,1]){
   sample(t,time,lane,point);
   droneGlow(out,point.x,point.y,point.z,THREAD,.075,.5,2,false,1,MEDIC_LINK_ORDER);
  }
 }
 for(let i=0;i<3;i++){
  const t=(time*.42+i/3)%1;sample(t,time,0,point);
  if(!ctx.visibility.enabled||ctx.visibility.canSee(point.x,point.y,point.z))droneGlow(out,point.x,point.y,point.z,MINT,.12,.8,2.2,false,1,MEDIC_LINK_ORDER);
 }
 // A segmented mint seal at the receiving body, with a soft halo rather than a solid disk.
 droneGlow(out,end.x,end.y,end.z,THREAD,.36,.28,7,false,2,MEDIC_LINK_ORDER);
}
