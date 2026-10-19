/** The safe widget protocol's world beacons, shared by any custom game. */
import type { ClientContext, FrameInfo } from "../system";
import type { DrawLists } from "../frame-builder";
import { GLOW_KIND } from "../particles";
import type { ScreenMarker } from "../../script/guest/screen";
import { el } from "../../ui/dom";
export class ScriptMarkers {
  private readonly root = el("div", "sg-markers kit");
  private nodes: HTMLElement[] = [];
  private cooldown = 0;
  constructor(mount: HTMLElement) { mount.append(this.root); }
  update(ctx: ClientContext, frame: FrameInfo, markers: readonly ScreenMarker[]): void {
    while (this.nodes.length < markers.length) { const n=el("div", "sg-world-marker");this.nodes.push(n);this.root.append(n); }
    const me = ctx.sim.soldier(ctx.localId), aspect = ctx.aspect();
    const pulse = (this.cooldown -= frame.dt) <= 0;
    if (pulse) this.cooldown = 2.2;
    this.nodes.forEach((n,i) => {
      const m=markers[i]; n.hidden=!m;
      if(!m) return;
      const p=ctx.camera.worldToScreen(m.x,m.y,aspect,.15);
      const distance=me?Math.hypot(me.x-m.x,me.y-m.y):0;
      n.hidden=p.x<.03||p.x>.97||p.y<.08||p.y>.85;
      n.style.left=`${p.x*100}%`;n.style.top=`${p.y*100}%`;n.dataset.kind=m.kind;
      const label=distance<11?m.label:"";if(n.textContent!==label)n.textContent=label;
      if(pulse && !n.hidden) ctx.glow.spawn({x:m.x,y:m.y,z:.04,life:1.5,size:.12,sizeEnd:m.kind==='breach'?1.9:1.2,color:m.kind==='breach'?[1,.08,.025]:[.85,.6,.12],kind:GLOW_KIND.Front,stretch:.035,fadeIn:.08,fadeOut:1.1});
    });
  }
  draw(frame: FrameInfo, out: DrawLists, markers: readonly ScreenMarker[]): void {
    for (const [i,m] of markers.entries()) if(m.kind!=='breach') out.lights.add({x:m.x,y:m.y,z:.35,radius:1.5,color:[.25+.04*Math.sin(frame.time*2+i),.15,.018]});
  }
  dispose(): void { this.root.remove(); }
}
