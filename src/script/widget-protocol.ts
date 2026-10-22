/** Shared validation at both sides of the wire. Text never becomes HTML. */
import type { PanelSpec } from "./guest/widgets";
export interface Widget extends PanelSpec { readonly id: string; readonly serial: number; readonly kind: "panel" | "menu" | "dialog"; }
export const widgetId = (s: unknown): s is string => typeof s === "string" && /^[a-zA-Z][\w.-]{0,47}$/.test(s);
export const widgetCommand = (s: unknown): s is string => typeof s === "string" && /^[!/][a-z0-9_.-]+(?: [a-zA-Z0-9_.-]+)*$/.test(s) && s.length<=160;
const text = (s: unknown, max=400): s is string => typeof s === "string" && s.length<=max;
const record = (v: unknown): v is Record<string, unknown> => v!==null&&typeof v==="object"&&!Array.isArray(v);
export function widgetOf(id: unknown, kind: unknown, value: unknown): Widget | null {
  if(!widgetId(id)||!["panel","menu","dialog"].includes(String(kind))||!record(value)||!text(value.title,80)) return null;
  const lines=kind==="dialog"?[value.message]:value.text??[], buttons=kind==="menu"?value.options:kind==="dialog"?value.choices:value.buttons??[], bars=value.bars??[];
  if(!Array.isArray(lines)||lines.length>8||!lines.every(v=>text(v)))return null;
  if(!Array.isArray(buttons)||buttons.length>16||buttons.some(b=>!record(b)||!text(b.label,80)||!widgetCommand(b.command)||b.disabled!==undefined&&typeof b.disabled!=="boolean"))return null;
  if(value.anchor!==undefined&&value.anchor!=="right"&&value.anchor!=="top")return null;
  if(value.anchor==="top"&&(kind!=="panel"||buttons.length>0))return null;
  if(!Array.isArray(bars)||bars.length>8||bars.some(b=>!record(b)||!text(b.label,80)||typeof b.value!=="number"||!Number.isFinite(b.value)||typeof b.max!=="number"||!Number.isFinite(b.max)||b.max<=0||b.value<0||b.value>b.max))return null;
  return {id,serial:0,kind:kind as Widget["kind"],title:value.title,text:lines,...(value.anchor?{anchor:value.anchor}:{}),
    bars:bars.map(b=>({label:b.label,value:b.value,max:b.max})),buttons:buttons.map(b=>({label:b.label,command:b.command,...(b.disabled===undefined?{}:{disabled:b.disabled})}))} as Widget;
}
/** Stored widgets use a normalized panel shape. Reject invalid payloads instead of partly rendering them. */
export function readWidgets(raw: unknown): Widget[] {
  if(!Array.isArray(raw)||raw.length>8)return [];
  const out:Widget[]=[];
  for(const v of raw){
    if(!record(v)||!widgetId(v.id)||!["panel","menu","dialog"].includes(String(v.kind)))return [];
    if(v.anchor==="top"&&v.kind!=="panel")return [];
    const checked=widgetOf(v.id,"panel",v);
    if(!checked||v.serial!==undefined&&(!Number.isSafeInteger(v.serial)||Number(v.serial)<0)||out.some(w=>w.id===v.id))return [];
    out.push({...checked,serial:Number(v.serial??0),kind:v.kind as Widget["kind"]});
  }
  return out;
}
