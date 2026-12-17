import {type Dir,type Journey,type Line,terminal} from './lines.ts'

export type Service={id:string;type:string;stopIndices:number[]}

// Representative free runs, not a departure board. Only the calls and
// directions are needed here. tests/services checks them against each edition's
// own timetable. Where several trips overlap, use the longest through run.
type Pattern=[id:string,type:string,stops:number[],bothWays?:boolean]
const express=[0,5,8,12,14,15]
const west=Array.from({length:14},(_,i)=>i)
const patterns:Record<string,Pattern[]>={
  T:[['rapid','快速',[...west,17,22],true],
     ['commuter-rapid','通勤快速',[22,17,16,15,14,...west.slice().reverse()]]],
  S:[['express','急行',[0,3,5,8,10,14,16,20],true]],
  F:[['express','急行',express,true],['commuter-express','通勤急行',[0,1,2,3,4,...express.slice(1)],true],
     ['through','Fライナー',express,true],['reserved','S-TRAIN',[15,12]],['reserved','S-TRAIN',[8,12]]],
  A:[['airport','エアポート快特',[6,7,8,9,12,14,17,19],true]],
  H:[['reserved','THライナー',[17,15,12,8,6,5,4,3,2,1]],['reserved','THライナー',[6,8,12,15,17]]],
  C:[['limited','特急',[17,10,7,3]]],
  Y:[['reserved','S-TRAIN',[21,17,12]]]
}

export function departures(line:Line,start:number,dir:Dir):Service[]{
  if(!line.stops[start]||!line.stops[start+dir])return []
  const count=Math.abs(terminal(line,dir)-start)+1
  const options:Service[]=[{id:'local',type:'各駅停車',stopIndices:Array.from({length:count},(_,i)=>start+i*dir)}]
  for(const [id,type,pattern,both] of patterns[line.code]??[]){
    const forward=(pattern[1]-pattern[0])*dir>0
    if(!forward&&!both)continue
    const calls=forward?pattern:pattern.slice().reverse()
    const at=calls.indexOf(start)
    if(at>=0&&at<calls.length-1)options.push({id,type,stopIndices:calls.slice(at)})
  }
  return options
}

export function stationRun(line:Line,start:number,dir:Dir,id='local'):Journey{
  const service=id==='local'?undefined:departures(line,start,dir).find(s=>s.id===id)
  return {line,start,dir,service}
}

// A moving express can be reported at a platform it skips. Both the
// simulation and a free run from that train start at its last actual call.
export function lastCall({line,start,dir,train}:Journey){
  const calls=train?.stopIndices
  if(calls?.length){
    for(let i=start;line.stops[i];i-=dir)if(calls.includes(i))return i
  }
  return start
}

export const serviceName=(plan:Journey)=>plan.train?.type||plan.service?.type||'各駅停車'
export const serviceStops=(plan:Journey)=>plan.train?.stopIndices??plan.service?.stopIndices
