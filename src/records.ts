import {branches,type Journey,type Line,type Network} from './lines.ts'
import {departures} from './services.ts'
import type {Result} from './simulation.ts'
import {freeRun} from './trip-links.ts'

export const recordKey='ts:records:v1'
export const historyLimit=50
type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>
type Section={from:number;to:number;service:string}
export type Entry=Section & Pick<Result,'score'|'error'|'automatic'|'assisted'|'corrected'> & {
  code:string;at:number;order:number;metres:number;partial:boolean
}
export type Best={score?:Entry;error?:Entry}
type Totals={metres:number;rides:number;drives:number;manual:Best;assisted:Best}
export type Leg=Section & Totals
// One mask per adjacent pair. Bit 0 travels with station order, bit 1
// goes the other way. Express services cover the same edges as locals.
export type LineStats=Totals & {ride:number[];drive:number[];legs:Leg[]}
export type Records={lines:Record<string,LineStats>;recent:Entry[]}
export type RecordUpdate={score:boolean;error:boolean;legScore:boolean;legError:boolean}

const totals=():Totals=>({metres:0,rides:0,drives:0,manual:{},assisted:{}})
function empty(net:Network):Records{
  const lines:Record<string,LineStats>={}
  for(const code of branches){
    const size=net[code].stops.length-1
    lines[code]={...totals(),ride:Array(size).fill(0),drive:Array(size).fill(0),legs:[]}
  }
  return {lines,recent:[]}
}

export function coverage({ride,drive}:LineStats){
  return {total:ride.length,covered:ride.filter((v,i)=>v||drive[i]).length,
    ride:ride.filter(Boolean).length,drive:drive.filter(Boolean).length}
}

function improve(best:Best,item:Entry){
  // Aggregate in any order after a reload. Ties belong to the first stop,
  // even if the device clock has changed since it was recorded.
  const score=!best.score||item.score>best.score.score||
    (item.score===best.score.score&&item.order<best.score.order)
  const error=!best.error||Math.abs(item.error)<Math.abs(best.error.error)||
    (Math.abs(item.error)===Math.abs(best.error.error)&&item.order<best.error.order)
  if(score)best.score=item
  if(error)best.error=item
  return {score,error}
}

// Restore only validated indices, service keys, numbers and flags.
// No HTML, train IDs or display names come from storage.
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
const count=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0
const positive=(v:unknown):v is number=>typeof v==='number'&&v>0&&v<=Number.MAX_SAFE_INTEGER
const station=(line:Line,i:unknown):i is number=>count(i)&&i<line.stops.length
function section(line:Line,v:Record<string,unknown>):Section|undefined{
  const {from,to,service}=v
  if(!station(line,from)||!station(line,to)||from===to||typeof service!=='string')return
  if(service!=='local'&&!departures(line,from,to>from?1:-1).some(s=>s.id===service&&s.stopIndices[1]===to))return
  return {from,to,service}
}
function entry(net:Network,value:unknown):Entry|undefined{
  if(!object(value))return
  const {code,at,order,metres,automatic,corrected,assisted,score,error,partial}=value
  if(typeof code!=='string'||!branches.includes(code)||!count(at)||at>8640000000000000||!count(order)||
     !positive(metres)||!count(score)||score>100||typeof error!=='number'||!Number.isFinite(error)||
     typeof automatic!=='boolean'||typeof corrected!=='boolean'||typeof assisted!=='boolean'||typeof partial!=='boolean')return
  const trip=section(net[code],value)
  if(trip)return {...trip,code,at,order,metres,automatic,assisted,corrected,score,error,partial}
}
function readLine(net:Network,code:string,target:LineStats,source:unknown){
  if(!object(source)||!Array.isArray(source.legs))return
  const unique=new Set<string>()
  for(const item of source.legs){
    if(!object(item))continue
    const trip=section(net[code],item)
    const {rides,drives,metres}=item
    if(!trip||!count(rides)||!count(drives)||!(rides+drives)||!positive(metres))continue
    const key=[trip.from,trip.to,trip.service].join('/')
    if(unique.has(key))continue
    unique.add(key)
    const leg={...totals(),...trip,metres,rides,drives}
    for(const field of ['manual','assisted'] as const){
      const best=item[field]
      if(!drives||!object(best))continue
      for(const kind of ['score','error'] as const){
        const mark=entry(net,best[kind])
        if(!mark||mark.code!==code||mark.automatic||mark.corrected||mark.assisted!==(field==='assisted')||
           mark.service!==trip.service||mark.from!==trip.from||mark.to!==trip.to)continue
        improve(leg[field],mark)
        improve(target[field],mark)
      }
    }
    target.legs.push(leg)
    target.rides+=rides;target.drives+=drives;target.metres+=metres
  }
  for(const mode of ['ride','drive'] as const){
    const data=source[mode]
    if(!Array.isArray(data)||data.length!==target[mode].length)continue
    target[mode]=data.map(v=>count(v)&&v<=3?v:0)
  }
}

function decode(net:Network,raw:string|null){
  const data=empty(net)
  if(!raw)return data
  try{
    const value:unknown=JSON.parse(raw)
    if(!object(value)||value.version!==1||!object(value.lines)||!Array.isArray(value.recent))return data
    for(const code of branches)readLine(net,code,data.lines[code],value.lines[code])
    for(const item of value.recent.slice(0,historyLimit)){
      const record=entry(net,item)
      if(record)data.recent.push(record)
    }
  }catch{ /* A malformed record must never prevent boarding. */ }
  return data
}

function encode(data:Records){
  const lines=Object.fromEntries(branches.filter(code=>data.lines[code].legs.length).map(code=>{
    const {ride,drive,legs}=data.lines[code]
    return [code,{ride,drive,legs}]
  }))
  return JSON.stringify({version:1,lines,recent:data.recent})
}

export class RecordBook {
  private net:Network
  private store?:Store
  private data:Records
  private previous?:string|null
  temporary=false
  constructor(net:Network,store?:Store){
    this.net=net
    this.data=empty(net)
    try{this.store=store??globalThis.localStorage}catch{ /* Private browsing. */ }
    this.temporary=!this.store
  }
  read(){
    // Check for another tab's arrivals or reset before recording. A failed
    // write leaves a usable in-memory book for this tab.
    if(!this.temporary){
      try{
        const raw=this.store!.getItem(recordKey)
        if(raw!==this.previous){
          this.data=decode(this.net,raw)
          this.previous=raw
        }
      }catch{this.temporary=true}
    }
    return this.data
  }
  arrive(plan:Journey,result:Result,metres:number,firstFull=result.from):RecordUpdate{
    const changes={score:false,error:false,legScore:false,legError:false}
    const {line,dir}=plan,{from,to,automatic,assisted,corrected,score,error}=result
    const code=line.code
    if(!branches.includes(code)||(dir!==1&&dir!==-1)||!station(line,from)||!station(line,to)||!station(line,firstFull)||
       (to-from)*dir<=0||(firstFull-from)*dir<0||(to-firstFull)*dir<0||!positive(metres)||
       !Number.isFinite(error)||!count(score)||score>100)return changes
    const service=freeRun(plan).service?.id??'local'
    const data=this.read(),stats=data.lines[code]
    const item:Entry={code,from,to,service,automatic,assisted,corrected,score,error,
      metres,at:Date.now(),order:stats.rides+stats.drives+1,partial:firstFull!==from}
    let leg=stats.legs.find(l=>l.from===from&&l.to===to&&l.service===service)
    if(!leg){
      leg={from,to,service,...totals()}
      stats.legs.push(leg)
    }
    const edges=automatic?stats.ride:stats.drive
    for(let i=firstFull;i!==to;i+=dir)edges[Math.min(i,i+dir)]|=dir===1?1:2
    for(const group of [stats,leg]){
      group.metres+=metres
      if(automatic)group.rides++
      else group.drives++
    }
    if(!automatic&&!corrected){
      const field=assisted?'assisted':'manual'
      const best=improve(stats[field],item),sectionBest=improve(leg[field],item)
      changes.score=best.score;changes.error=best.error
      changes.legScore=sectionBest.score;changes.legError=sectionBest.error
    }
    data.recent.unshift(item)
    data.recent.length=Math.min(data.recent.length,historyLimit)
    if(!this.temporary){
      try{
        const raw=encode(data)
        this.store!.setItem(recordKey,raw)
        this.previous=raw
      }catch{this.temporary=true}
    }
    return changes
  }
  clear(){
    this.data=empty(this.net)
    this.previous=undefined
    try{
      if(!this.store)return false
      this.store.removeItem(recordKey)
      this.temporary=false
      return true
    }catch{this.temporary=true;return false}
  }
}
