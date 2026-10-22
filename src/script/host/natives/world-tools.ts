/** Bounded script world queries and mutations, through shared engine paths. No client-supplied code. */
import * as smath from "../../../core/smath";
import { BUILDINGS, ITEMS, PROJECTILES } from "../../../sim/content";
import { placeSite, planRefusal } from "../../../sim/build/place";
import { snapSpot } from "../../../sim/build/geometry";
import { contentAllowed } from "../../../sim/script-content";
import { changeTile, tileHp } from "../../../sim/damage/tiles";
import { solidBox } from "../../../sim/world/blockers";
import { kindOf } from "../../../sim/world/kinds";
import { obb, obbOverlap, circleOut, push } from "../../../sim/world/obb";
import { traceLine } from "../../../sim/hitscan";
import { control } from "../../../sim/hooks/control";
import { FLOOR, SOLID, SOLID_HEIGHT, WALL } from "../../../sim/map-types";
import { findPath } from "../../../sim/pathfinding";
import { trySpawnProjectile } from "../../../sim/projectiles/projectile";
import type { NativeFn } from "../../engine/quickjs";
import type { HostedScript } from "../script";

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const int = (n: unknown): n is number => finite(n) && Number.isInteger(n);
const solids = ["floor", "low", "wall", "tall"] as const;
const floors = Object.keys(FLOOR), walls = Object.keys(WALL);
type Args = Record<string, any>;
export function worldToolNatives(hs: HostedScript): Record<string, NativeFn> {
  const ctx = () => hs.api.sim;
  const position = (p: Args): boolean => finite(p?.x) && finite(p?.y) && p.x >= 0 && p.y >= 0 && p.x < ctx().map.w && p.y < ctx().map.h;
  const query = (op: string, p: Args): unknown => {
    hs.spendNativeWork(1);
    const c = ctx(), map = c.map;
    if (op === "raycast" || op === "path") {
      if (!position(p.from) || !position(p.to)) return null;
      if (op === "path") {
        if (!int(p.maxNodes) || p.maxNodes < 1 || p.maxNodes > 4096) return null;
        hs.spendNativeWork(p.maxNodes);
        const [sx,sy,gx,gy] = [p.from.x,p.from.y,p.to.x,p.to.y].map(Math.floor);
        if (!map.isWalkable(sx!,sy!)) return null;
        return findPath(map,sx!,sy!,gx!,gy!,p.maxNodes);
      }
      const z = p.from.z ?? 1.2, toZ = p.to.z ?? 1.2;
      if (p.from.z === null || p.to.z === null) return null;
      if (!finite(z) || !finite(toZ) || z < 0 || toZ < 0 || z > 32 || toZ > 32) return null;
      const dx=p.to.x-p.from.x, dy=p.to.y-p.from.y, distance=smath.hypot(dx,dy);
      if (distance < 1e-6 || distance > 256) return null;
      hs.spendNativeWork(Math.ceil(distance*2));
      const h=traceLine(map,p.from.x,p.from.y,z,dx/distance,dy/distance,(toZ-z)/distance,distance);
      return h ? {x:h.x,y:h.y,z:h.z,distance:h.t,tileX:h.tx,tileY:h.ty,normal:{x:h.nx,y:h.ny,z:h.nz}} : null;
    }
    if (!position(p)) return op === "walkable" ? false : null;
    const x=Math.floor(p.x), y=Math.floor(p.y);
    if (op === "walkable") return map.isWalkable(x,y);
    if (op !== "tile" || !int(p.x) || !int(p.y)) return null;
    return {x,y,solid:solids[map.solidAt(x,y)],height:map.heightAt(x,y),floor:floors[map.floorAt(x,y)],wall:walls[map.wallAt(x,y)],flags:map.flagsAt(x,y),hp:tileHp(c,x,y),walkable:map.isWalkable(x,y)};
  };
  const mutate = (op: string, p: Args): unknown => {
    hs.must("Changing the world");
    hs.spendNativeWork(64);
    const c=ctx(), map=c.map;
    if (!position(p)) return op === "tile" ? false : null;
    if (op === "tile") {
      if (!int(p.x)||!int(p.y)||!p.edit||typeof p.edit!=="object"||Array.isArray(p.edit)) return false;
      const i=map.index(p.x,p.y), e=p.edit;
      if (c.state.owned.some(t=>t.i===i) || c.state.entities.some(t=>!t.dead&&t.kind==="door"&&Math.floor(t.x)===p.x&&Math.floor(t.y)===p.y)) return false;
      if (Object.keys(e).some(k=>!["solid","height","floor","wall","flags","hp"].includes(k))) return false;
      if (e.solid!==undefined&&!solids.includes(e.solid) || e.floor!==undefined&&!floors.includes(e.floor) || e.wall!==undefined&&!walls.includes(e.wall)) return false;
      if (e.height!==undefined&&(!finite(e.height)||e.height<0||e.height>3) || e.hp!==undefined&&(!finite(e.hp)||e.hp<0||e.hp>100000) || e.flags!==undefined&&(!int(e.flags)||e.flags<0||e.flags>255)) return false;
      const solid=e.solid===undefined?map.solidAt(p.x,p.y):solids.indexOf(e.solid);
      const height=e.height??(e.solid===undefined?map.heightAt(p.x,p.y):SOLID_HEIGHT[solid]!);
      if ((solid===SOLID.Floor)!==(height===0)) return false;
      if (solid!==SOLID.Floor && c.state.soldiers.some(s=>s.alive&&s.x+s.radius>p.x&&s.x-s.radius<p.x+1&&s.y+s.radius>p.y&&s.y-s.radius<p.y+1)) return false;
      if (solid!==SOLID.Floor) {
        const cell={x:p.x+.5,y:p.y+.5,angle:0,hl:.5,hw:.5}, box=obb(), overlap=push();
        if(c.state.entities.some(entity=>{
          if(entity.dead)return false;
          if(solidBox(entity,box))return obbOverlap(cell,box,overlap);
          const body=kindOf(entity).body?.(entity);
          return !!body&&!body.open&&body.shape!=="box"&&circleOut(cell,entity.x,entity.y,body.r,overlap);
        }))return false;
      }
      return changeTile(c,p.x,p.y,{solid,height,wall:e.wall===undefined?map.wallAt(p.x,p.y):walls.indexOf(e.wall),flags:e.flags??map.flagsAt(p.x,p.y),hp:e.hp??c.state.tiles.find(t=>t.i===i)?.hp??0,...(e.floor===undefined?{}:{floor:floors.indexOf(e.floor)})});
    }
    if (op === "projectile") {
      if (["z","vx","vy","vz","owner","fuse"].some(k=>Object.hasOwn(p,k)&&!finite(p[k]))) return null;
      if (typeof p.def!=="string"||!PROJECTILES.has(p.def)||c.state.entities.filter(e=>!e.dead&&e.kind==="projectile").length>=256) return null;
      const owner=p.owner??-1, s=c.state.soldiers.find(s=>s.id===owner), item=p.item??p.def;
      if (!int(owner)||(owner!==-1&&!s)||typeof item!=="string"||!ITEMS.has(item)||!contentAllowed(c.state,item,"item")) return null;
      const v={z:p.z??1,vx:p.vx??0,vy:p.vy??0,vz:p.vz??0};
      if (Object.values(v).some(n=>!finite(n)||Math.abs(n)>200)||v.z<0||v.z>32||p.fuse!==undefined&&(!finite(p.fuse)||p.fuse< -1||p.fuse>120)) return null;
      return trySpawnProjectile(c,{def:p.def,item,owner,team:s?.team??-1,x:p.x,y:p.y,...v,...(p.fuse===undefined?{}:{fuse:p.fuse})})?.id??null;
    }
    if (op === "building") {
      if (p.turn === null) return null;
      const def=typeof p.def==="string"?BUILDINGS.find(p.def):undefined;
      const by=c.state.soldiers.find(s=>s.id===p.owner&&s.alive);
      if (!def||!by||!int(p.turn??0)||Math.abs(p.turn??0)>1024) return null;
      const base=snapSpot(def,p.turn??0,p.x,p.y);
      const q=c.hooks.buildAttempt.size?control(c,"buildAttempt",{soldierId:by.id,def:def.id,...base}):base;
      if (!q||!position(q)) return null;
      const spot={x:q.x,y:q.y,angle:q.angle};
      if (planRefusal(c,by,def,spot)) return null;
      return placeSite(c,by,def,spot).id;
    }
    throw new Error(`Unknown world operation ${op}`);
  };
  return {wQuery:(op,json)=>JSON.stringify(query(String(op),JSON.parse(String(json)))),wDo:(op,json)=>JSON.stringify(mutate(String(op),JSON.parse(String(json))))};
}
