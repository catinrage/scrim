import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { scriptHttp } from "../server/script-http";
import { hostScripts } from "../server/scripts";
import { httpError, httpRequest, type HttpClient } from "../src/script/host/fetch-policy";
import { ScriptHost } from "../src/script/host/host";
import type { FetchResult } from "../src/script/guest/fetch";
import { encodeReplay, parseReplay, playReplay, ReplayRecorder, type ReplayRecipe } from "../src/sim/replay";
import { mapById } from "../src/maps";
import { createMatch } from "../src/sim/recipe";
import { projectState, GROUPS, SCRIPT_HOST_GROUPS } from "../src/sim/field-groups";
import { example, hostedMatch, NONE, source } from "./script-host-fixtures";
const recipe: ReplayRecipe = {mode:"dm",map:"dust-yard",bots:[2],seed:8721};
const hosts: ScriptHost[]=[];
const servers: ReturnType<typeof Bun.serve>[]=[];
const dirs: string[]=[];
afterEach(()=>{for(const h of hosts.splice(0))h.close();for(const s of servers.splice(0))s.stop(true);for(const d of dirs.splice(0))rmSync(d,{recursive:true,force:true});});
const serve=(fetch: (request: Request)=>Response|Promise<Response>)=>{const s=Bun.serve({port:0,fetch});servers.push(s);return `http://127.0.0.1:${s.port}`;};
async function until(check:()=>boolean){for(let i=0;i<1000;i++){if(check())return;await Bun.sleep(2);}throw Error("HTTP condition did not finish");}
const result=(body="{}",status=200):FetchResult=>({ok:status>=200&&status<300,status,statusText:"",url:"https://api.example.com/",headers:{},body,error:null});
const code=(url:string)=>`import {fetch,onFetch,store} from "scrim";
 onFetch("reply",(r,data)=>{store.set("response",{ok:r.ok,status:r.status,body:r.body,error:r.error,data});});
 fetch(${JSON.stringify(url)},"reply",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer demo"},body:JSON.stringify({score:42})},{player:7});`;

test("a custom script sends HTTP POST from the server and gets status/body/headers/context without blocking ticks",async()=>{
 let release!:()=>void;const wait=new Promise<void>(r=>release=r);let received:any;
 const origin=serve(async r=>{received={method:r.method,auth:r.headers.get("authorization"),body:await r.json()};await wait;return Response.json({accepted:true},{status:201});});
 const h=await hostedMatch(recipe,[source("demo",code(origin))],{http:scriptHttp({demo:[origin]})});hosts.push(h.host);
 await until(()=>!!received);for(let i=0;i<5;i++)h.sim.step(NONE);
 expect(h.sim.state.scripts!.bags.demo!.data.response).toBeUndefined();expect(h.sim.state.tick).toBe(5);
 release();await until(()=>!!h.sim.state.scripts!.bags.demo!.data.response);
 expect(received).toEqual({method:"POST",auth:"Bearer demo",body:{score:42}});
 expect(h.sim.state.scripts!.bags.demo!.data.response).toMatchObject({status:201,ok:true,body:'{"accepted":true}',data:{player:7}});
 expect(h.sim.actionLog.at(-1)!.action).toMatchObject({type:"script",op:"call",name:"fetch:done"});
 expect(h.sim.state.scripts!.bags.demo!.host!.http!.pending).toEqual({});
});

test("GET/HTTP errors, exact per-game origin policy, redirects and malicious request forms",async()=>{
 let calls=0;const forbidden=serve(()=>{calls++;return new Response("secret");});
 const origin=serve(r=>r.url.endsWith("/redirect")?Response.redirect(forbidden,302):new Response("missing",{status:404}));
 const client=scriptHttp({demo:[origin]});const request=(url:string)=>httpRequest(JSON.stringify({url,callback:"reply",options:{}}));const signal=new AbortController().signal;
 expect(await client.request("demo",request(`${origin}/missing`),signal)).toMatchObject({status:404,ok:false,body:"missing",error:null});
 expect(await client.request("other",request(origin),signal)).toMatchObject({status:0,error:expect.stringContaining("not allowed")});
 expect(await client.request("demo",request(forbidden),signal)).toMatchObject({status:0,error:expect.stringContaining("not allowed")});
 expect(await client.request("demo",request(`${origin}/redirect`),signal)).toMatchObject({status:302});expect(calls).toBe(0);
 for(const bad of [{url:"file:///etc/passwd"},{url:"http://user:secret@example.com"},{options:{method:"CONNECT"}},{options:{headers:{Host:"localhost"}}},{options:{headers:{"X-Test":"a\r\nb"}}},{options:{method:"POST",body:"x".repeat(16385)}},{options:{timeoutMs:10001}}])expect(()=>httpRequest(JSON.stringify({url:origin,callback:"reply",...bad}))).toThrow();
});

test("timeouts and body limits report bounded errors and release the response stream",async()=>{
 const origin=serve(r=>r.url.endsWith("/slow")?new Promise<Response>(resolve=>setTimeout(()=>resolve(new Response("late")),80)):new Response(new ReadableStream({start(c){c.enqueue(new Uint8Array(17000));c.close();}})));
 const client=scriptHttp({demo:[origin]});const signal=new AbortController().signal;
 const req=(path:string,timeoutMs=5000)=>httpRequest(JSON.stringify({url:origin+path,callback:"reply",options:{timeoutMs}}));
 expect(await client.request("demo",req("/slow",10),signal)).toMatchObject({status:0,error:expect.stringContaining("timed out")});
 expect(await client.request("demo",req("/large"),signal)).toMatchObject({status:0,error:expect.stringContaining("too large")});
});

test("full replay and snapshots with pending requests use recorded completions and never call a live client",async()=>{
 let complete!:(r:FetchResult)=>void;const waiting=new Promise<FetchResult>(r=>complete=r);let calls=0;
 const h=await hostedMatch(recipe,[source("demo",`import {fetch,onFetch,store,command} from "scrim";onFetch("reply",(r,data)=>store.set("answer",{body:r.body,data}));command("request",()=>fetch("https://api.example.com/profile","reply",{},"Ada"));`)],{http:{request:()=>{calls++;return waiting;}}});hosts.push(h.host);
 const all=new ReplayRecorder(h.sim,recipe);h.host.runCommand("request",[]);h.sim.step(NONE);all.record(NONE);
 const here=new ReplayRecorder(h.sim,recipe,undefined,true);
 const early=all.replay(), frozen=encodeReplay(early);
 await until(()=>calls===1);complete(result('{"coins":73}'));await until(()=>!!h.sim.state.scripts!.bags.demo!.data.answer);
 h.sim.step(NONE);all.record(NONE);here.record(NONE);
 expect(encodeReplay(early)).toBe(frozen);
 const finalState=h.sim.stateHash();
 for(const recorder of [all,here]){
  const tape=parseReplay(encodeReplay(recorder.replay()));let touched=0;
  const resolver=await ScriptHost.resolver(tape.scripts!,{http:{request:async()=>{touched++;return httpError("must not connect");}}});
  expect(playReplay(tape,mapById,undefined,resolver)).toMatchObject({ok:true,final:finalState});expect(touched).toBe(0);
 }
 expect(calls).toBe(1);
});

test("cancel, unload, host close and failed initialization abort work and suppress late callbacks",async()=>{
 const signals:AbortSignal[]=[];const resolvers:((r:FetchResult)=>void)[]=[];
 const http:HttpClient={request:(_id,_r,signal)=>{signals.push(signal);return new Promise(r=>resolvers.push(r));}};
 const scripts=`import {fetch,onFetch,store,command,cancelFetch} from "scrim";onFetch("reply",()=>store.set("late",true));const id=fetch("https://api.example.com/","reply");command("cancel",()=>{store.set("cancelled",cancelFetch(id));});`;
 for(const action of ["cancel","unload","close"]){
  const before=signals.length;
  const h=await hostedMatch(recipe,[source("demo",scripts)],{http});hosts.push(h.host);await until(()=>signals.length===before+1);
  const at=signals.length-1;
  if(action==="cancel")h.host.runCommand("cancel",[]);else if(action==="unload")h.host.remove("demo");else h.host.close();
  expect(signals[at]!.aborted).toBe(true);resolvers[at]!(result());await Bun.sleep(2);
  expect(h.sim.state.scripts!.bags.demo!.data.late).toBeUndefined();
 }
 let started=0;const h=await hostedMatch(recipe,[source("bad",scripts+`;throw Error("initialization failed");`)],{http:{request:async()=>{started++;return result();}}});hosts.push(h.host);await Bun.sleep(2);expect(started).toBe(0);expect(h.sim.scripts.has("bad")).toBe(false);
});

test("callback failures use normal script policy; pending limit is deterministic and private",async()=>{
 const http:HttpClient={request:async()=>result()};
 const h=await hostedMatch(recipe,[source("demo",`import {fetch,onFetch,store} from "scrim";onFetch("bad",()=>{throw Error("callback failed")});for(let i=0;i<5;i++)try{fetch("https://api.example.com/","bad");}catch(e){store.set("limit",e.message);}`)],{http});hosts.push(h.host);
 expect(h.sim.state.scripts!.bags.demo!.data.limit).toContain("limit reached");await until(()=>h.host.status()[0]!.errors===4);
 expect(h.host.status()[0]!.running).toBe(true);
 expect(SCRIPT_HOST_GROUPS.http).toBe("server");
 const visible=projectState(h.sim.state,GROUPS.public);
 expect(visible.scripts?.bags.demo?.host).toBeUndefined();
});

test("production factory loads operator permissions; browser single-player reports unavailable asynchronously",async()=>{
 const root=mkdtempSync(join(tmpdir(),"scrim-fetch-"));dirs.push(root);const origin=serve(()=>new Response("from backend"));
 await Bun.write(join(root,"script-http.json"),JSON.stringify({demo:[origin]}));
 const h=await hostScripts([],()=>{},()=>false,root,[source("demo",code(origin))]);hosts.push(h);
 const {sim}=createMatch({...recipe,map:mapById(recipe.map)});h.attachSet(sim,await h.prepare(),true);
 await until(()=>!!sim.state.scripts!.bags.demo!.data.response);expect(sim.state.scripts!.bags.demo!.data.response).toMatchObject({body:"from backend",status:200});
 const b=await hostedMatch(recipe,[source("demo",code(origin))]);hosts.push(b.host);await until(()=>!!b.sim.state.scripts!.bags.demo!.data.response);expect(b.sim.state.scripts!.bags.demo!.data.response).toMatchObject({status:0,error:expect.stringContaining("unavailable")});
});

test("out-of-order HTTP completion and cancellation quotas replay identically",async()=>{
 const resolvers:((r:FetchResult)=>void)[]=[];
 const h=await hostedMatch(recipe,[source("demo",`import {fetch,onFetch,store} from "scrim";onFetch("reply",(r,data)=>store.set("order",[...(store.get("order")??[]),data]));fetch("https://api.example.com/a","reply",{},"a");fetch("https://api.example.com/b","reply",{},"b");`)],{http:{request:()=>new Promise(r=>resolvers.push(r))}});hosts.push(h.host);
 const recorder=new ReplayRecorder(h.sim,recipe);await until(()=>resolvers.length===2);
 resolvers[1]!(result());await until(()=>!!h.sim.state.scripts!.bags.demo!.data.order);
 resolvers[0]!(result());await until(()=>(h.sim.state.scripts!.bags.demo!.data.order as unknown[]).length===2);
 h.sim.step(NONE);recorder.record(NONE);expect(h.sim.state.scripts!.bags.demo!.data.order).toEqual(["b","a"]);
 const tape=parseReplay(encodeReplay(recorder.replay()));expect(playReplay(tape,mapById,undefined,await ScriptHost.resolver(tape.scripts!))).toMatchObject({ok:true});
 const q=await hostedMatch(recipe,[source("quota",`import {fetch,onFetch,cancelFetch,store} from "scrim";onFetch("reply",()=>{});for(let i=0;i<257;i++)try{cancelFetch(fetch("https://api.example.com/","reply"));}catch(e){store.set("limit",e.message);}`)],{http:{request:async()=>{throw Error("cancelled requests must not start");}}});hosts.push(q.host);
 expect(q.sim.state.scripts!.bags.quota!.host!.http!.cursor).toBe(256);expect(q.sim.state.scripts!.bags.quota!.data.limit).toContain("limit reached");
});

test("the SDK example performs GET and POST against a backend",async()=>{
 let posted:any;const origin=serve(async r=>r.method==="POST"?(posted=await r.json(),Response.json({accepted:true},{status:201})):Response.json({coins:100}));
 const h=await hostedMatch(recipe,[example("fetch-profile.ts")],{http:scriptHttp({"fetch-profile":[origin]})});hosts.push(h.host);
 expect(h.host.setRule("http_demo.backend",origin)).toBe(true);
 const id=h.sim.state.soldiers[0]!.id;
 h.sim.dispatch({type:"script",op:"call",id:"fetch-profile",name:"cmd:profile",args:[id]});
 await until(()=>!!h.sim.state.scripts!.bags["fetch-profile"]!.soldiers[String(id)]?.backendCoins);
 expect(h.sim.state.scripts!.bags["fetch-profile"]!.soldiers[String(id)]!.backendCoins).toBe(100);
 h.sim.dispatch({type:"script",op:"call",id:"fetch-profile",name:"cmd:submit",args:[id]});await until(()=>!!posted);
 expect(posted).toMatchObject({player:h.sim.state.soldiers[0]!.name,kills:0,deaths:0});
 await until(()=>Object.keys(h.sim.state.scripts!.bags["fetch-profile"]!.host!.http!.pending).length===0);
});
