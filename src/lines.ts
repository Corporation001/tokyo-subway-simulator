import { getTrainSpec, type TrainSpec } from './train/fleet.ts'
import type {Service} from './services.ts'
import { lineName, registerStops } from './i18n.ts'

export type Dir = 1 | -1
export type Stop = { name:string; en:string; code:string; d:number; x:number; y:number; id?:string }
export type Point = [x:number, y:number, d:number]
export type Line = {
  code:string; name:string; en:string; color:string; ink:string; operator:string
  max:number; accel:number; brake:number; train:TrainSpec; model:string; home:number
  stops:Stop[]; path:Point[]; length:number
}
export type Network = Record<string,Line>
export type Journey = { line:Line; start:number; dir:Dir; train?:Vehicle; service?:Service }
export type Vehicle = {
  id:string; number:string; line:string; from:number; to:number|null; dir:Dir; destination:string; type:string
  delay:number|null; updatedAt:number; progress:number; segmentSeconds:number; destinationIndex:number
  basis:'live'|'timetable'|'pattern'; stopIndices:number[]
}
export type Feed = {
  now:number
  lines:Record<string,{status:'normal'|'disrupted'|'unknown';text:string;updatedAt:number|null;source:'metro'|'odpt'|null;stale:boolean;trainsAvailable:boolean;closed?:boolean}>
  trains:Vehicle[]; estimates:Vehicle[]
  feeds:Record<string,{state:'ok'|'stale'|'unavailable'|'disabled';fetchedAt:number|null;sourceAt:number|null;url:string}>
}

export const lines = [...'GMHTCYZNFAISE']
export const branches = [...lines,'Mb']
export const isToei = (code:string) => ['A','I','S','E'].includes(code)
export const mainCode = (code:string)=>code==='Mb'?'M':code
export const home = (line:Line):Journey=>({line,start:line.home,dir:line.home===line.stops.length-1?-1:1})
export const terminal = (line:Line,dir:Dir)=>dir>0 ? line.stops.length-1 : 0
export const clamp = (v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v))
export const mix = (a:number,b:number,t:number)=>a+(b-a)*t
export const smoothstep = (a:number,b:number,x:number)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)}
export const mod = (a:number,m:number)=>(a%m+m)%m
export const sign = (v:number):Dir=>v<0?-1:1
export const km = (m:number)=>m>=1000?(m/1000).toFixed(1)+' km':Math.round(m)+' m'
export const jst = (when:number) => new Date(when+9*3600000).toISOString().slice(11,19)
export const jp = (s:string)=>s.normalize('NFKC').toLowerCase().replace(/[ヶケ]/g,'け').replace(/[\s・ー‐\-]/g,'')
export const routeName=(line:Line)=>lineName(line.code)
export const seatName=(plan:Journey)=>plan.line.stops[plan.start].name
export const destIndex=(plan:Journey)=>plan.train?.destinationIndex??plan.service?.stopIndices.at(-1)??terminal(plan.line,plan.dir)
export const destName=(plan:Journey)=>plan.line.stops[destIndex(plan)]?.name??plan.line.stops[terminal(plan.line,plan.dir)].name
export const meta:Record<string,[string,string,string,number,number,number,number]> = {
  // Display colour, line speed (km/h), representative startup and service braking (km/h/s), initial station
  G:['銀座','Ginza','#ffa51f',65,3.3,3.5,8],
  M:['丸ノ内','Marunouchi','#ff4649',75,3.2,3.5,15],
  Mb:['丸ノ内','Marunouchi Branch','#ff595e',65,3.2,3.5,0],
  H:['日比谷','Hibiya','#b9c6d2',80,3.3,3.5,3],
  T:['東西','Tozai','#16b7ed',100,3.3,3.5,8],
  C:['千代田','Chiyoda','#04c796',80,3.3,3.5,2],
  Y:['有楽町','Yurakucho','#deba6b',80,3.3,3.5,17],
  Z:['半蔵門','Hanzomon','#ab8cfa',80,3.3,3.5,0],
  N:['南北','Namboku','#26d1c8',80,3.3,3.5,6],
  F:['副都心','Fukutoshin','#c67845',80,3.3,3.5,8],
  A:['浅草','Asakusa','#ff7792',70,3.3,3.5,9],
  I:['三田','Mita','#3793fa',75,3.3,3.5,8],
  S:['新宿','Shinjuku','#95d940',75,3.3,3.5,0],
  E:['大江戸','Oedo','#e254a5',70,3.0,3.5,0]
}
export function networkFrom(data:Record<string,Pick<Line,'path'|'stops'>>):Network {
  return Object.fromEntries(branches.map(code=>{
    const [ja,en,color,max,accel,brake,home]=meta[code]
    const train=getTrainSpec(code)
    const {stops,path}=data[code]
    registerStops(stops)
    const name=ja+'線'
    const model=train.series+(isToei(code)?'形':'系')
    const operator=isToei(code)?'都営地下鉄':'東京メトロ'
    const ink=['M','Mb','I','E','F'].includes(code)?'#fff':'#11151c'
    return [code,{code,name,en:en+' Line',operator,color,ink,max,accel,brake,home,train,model,stops,path,length:stops.at(-1)!.d}]
  }))
}
export async function loadNetwork(request?:Promise<Response|null>):Promise<Network> {
  const response=await (request??fetch('/data/rail.json'))
  if(!response?.ok)throw Error('Network data unavailable')
  return networkFrom(await response.json())
}

export function segment<T>(path:T[],d:number,station:(x:T)=>number) {
  let lo=0,hi=path.length-1
  while(hi-lo>1){const mid=(lo+hi)>>1; if(station(path[mid])<=d)lo=mid;else hi=mid}
  return lo
}
export function pointAt(path:Point[], d:number){
  const n=segment(path,d,p=>p[2]), a=path[n], b=path[n+1]
  const t=clamp((d-a[2])/(b[2]-a[2]),0,1)
  return {x:mix(a[0],b[0],t),y:mix(a[1],b[1],t),angle:Math.atan2(b[1]-a[1],b[0]-a[0])}
}
export function progressAt(v:Vehicle,since=0){
  return v.to===null?0:clamp(v.progress+Math.min(30,Math.max(0,since))/Math.max(1,v.segmentSeconds),0,.982)
}
export function position(v:Vehicle,line:Line,since=0){
  const {from,to}=v
  const origin=line.stops[from].d
  if(to===null)return origin
  return mix(origin,line.stops[to].d,progressAt(v,since))
}
export function optionsAt(network:Network, name:string){
  return Object.values(network).flatMap(line=>line.stops.flatMap((st,index)=>st.name===name?[{line,st,index}]:[]))
}
