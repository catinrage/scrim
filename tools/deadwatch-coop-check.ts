/** Two real clients of the shipped server: private progression, readiness, a wave and a safe departure.
 * Run after `bun run server:build`. Saved data lives in a fresh temporary directory.
 */
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {HeadlessClient} from './net-client';
import {MemoryMapCache} from '../src/client/join/map-cache';
import {screenFor} from '../src/ui/script-screen-model';
const root=`${import.meta.dir}/..`,cwd=await mkdtemp(`${tmpdir()}/scrim-coop-check-`);
const server=Bun.spawn([`${root}/release/server/scrim-server`,`--config=${root}/examples/deadwatch/server.json`,'--port=0','--console=off','--log-every=0'],{cwd,stdin:'ignore',stdout:'pipe',stderr:'pipe'});
let output='';
const read=(async()=>{for await(const bytes of server.stdout)output+=new TextDecoder().decode(bytes);})();
const errors=(async()=>{for await(const bytes of server.stderr)output+=new TextDecoder().decode(bytes);})();
const clients:HeadlessClient[]=[];
async function until(done:()=>boolean,what:string):Promise<void>{
 const end=performance.now()+12000;
 while(!done()){
  if(performance.now()>end)throw Error(`Timed out: ${what}`);
  if(server.exitCode!==null)throw Error(`Server exited: ${server.exitCode}`);
  for(const c of clients)c.advance(1/64);
  await Bun.sleep(16);
 }
}
const check=(ok:unknown,what:string):void=>{if(!ok)throw Error(what);};
try{
 await until(()=>/scrim-server listening (\{[^\n]+\})/.test(output),'server listening');
 const address=`ws://127.0.0.1:${JSON.parse(output.match(/scrim-server listening (\{[^\n]+\})/)![1]!).port}`;
 for(const name of ['Ada','Bo']){
  const c=await HeadlessClient.join(address,name,{env:{maps:[],mapCache:new MemoryMapCache(),answerWaitMs:5000,mapWaitMs:5000}});
  clients.push(c);c.enter(0);
 }
 const [a,b]=clients as [HeadlessClient,HeadlessClient];
 const view=(c:HeadlessClient)=>screenFor(c.sim.state,c.you);
 await until(()=>clients.every(c=>view(c)?.tree?.points===3),'both private planners');
 a.driver.chat!.say('!deadwatch talent constitution',false);
 b.driver.chat!.say('!deadwatch talent steady',false);
 await until(()=>clients.every(c=>view(c)?.tree?.points===2),'separate talent purchases');
 check(view(a)!.tree!.nodes.find(n=>n.id==='constitution')?.rank===1,'Ada lacks own talent');
 check(view(b)!.tree!.nodes.find(n=>n.id==='constitution')?.rank===0,'Ada talent leaked to Bo');
 a.driver.chat!.say('!deadwatch buy medkit',false);
 await until(()=>view(a)?.balance===190,'private salvage debit');
 check(view(b)?.balance===300,'Ada spent Bo salvage');
 for(const c of clients){
  const other=c===a?b:a,bag=c.sim.state.scripts?.bags.deadwatch;
  check(!bag?.data.run,'Server-only economy leaked to client');
  check(!screenFor(c.sim.state,other.you),'A client received another survivor planner');
  check(c.me?.team===0,'Survivors not on the same side');
 }
 a.driver.chat!.say('!deadwatch ready',false);
 await until(()=>view(a)?.actions?.[0]?.label.includes('cancel')===true,'Ada ready');
 check(view(b)?.phase==='prepare','One survivor skipped teammate planning');
 b.driver.chat!.say('!deadwatch ready',false);
 await until(()=>clients.every(c=>view(c)?.phase==='active'),'shared wave');
 check(view(a)!.total>9,'Wave did not scale for the squad');
 const total=view(b)!.total;
 a.leave();clients.splice(0,1);
 await until(()=>!b.sim.soldier(a.you),'departed survivor removed');
 check(view(b)!.tree!.points===2&&view(b)!.total===total,'Departure reset teammate');
 check(!/script deadwatch:.*(?:error|disabled)/i.test(output),'Script failed in compiled server');
 console.log(JSON.stringify({compiledServer:true,clients:2,privateTalents:true,privateSalvage:true,privateScreens:true,sharedWave:true,infected:total,departureKeepsBuild:true}));
}finally{
 for(const c of clients)c.leave();
 if(server.exitCode===null)server.kill('SIGTERM');await server.exited;await Promise.all([read,errors]);await rm(cwd,{recursive:true,force:true});
}
