import {displayCode} from './identity.ts'
import {isEnglish} from './i18n.ts'
import {branches,home,type Journey,type Network} from './lines.ts'
import {departures,lastCall,stationRun} from './services.ts'
import type {Mode} from './simulation.ts'

export type StartMode=Mode|'platform'
export type LinkMode='map'|StartMode
const routeKeys=['line','from','dir','service']

/** 'from' is the zero-based visit on this line. A station number alone
 * can't distinguish the two visits to Tochomae or the branch junction. */
export function readTrip(net:Network,query:string){
  const params=new URLSearchParams(query)
  const one=(key:string)=>params.getAll(key).length===1?params.get(key):null
  const lineId=one('line')?.toUpperCase()
  const code=branches.find(k=>displayCode(k)===lineId||k.toUpperCase()===lineId)
  const line=net[code??'G']
  const from=one('from')
  const index=from&&/^(0|[1-9]\d*)$/.test(from)?Number(from):-1
  const validStart=!!code&&!!line.stops[index]
  const start=validStart?index:line.home
  const dir=start===0?1:start===line.stops.length-1?-1:one('dir')==='-1'?-1:1
  const plan=validStart?stationRun(line,start,dir,one('service')??'local'):home(line)
  const requested=one('mode')
  // Don't auto-launch the wrong route when a damaged link loses its origin.
  const hasRoute=routeKeys.some(k=>params.has(k))
  const mode:LinkMode=(validStart||!hasRoute)&&
    (requested==='drive'||requested==='ride'||requested==='platform')?requested:'map'
  return {plan,mode,preset:hasRoute||params.has('mode')}
}

/** Only validated free-run data can leave the game. Train IDs expire and a
 * feed may include short workings or through services we can't reproduce. */
export function freeRun(plan:Journey):Journey{
  const {line,dir,train}=plan
  const start=lastCall(plan)
  if(!train)return stationRun(line,start,dir,plan.service?.id)
  const option=departures(line,start,dir).find(d=>d.type===train.type)
  if(option){
    // Unmatched observations sometimes carry an express name but stop at
    // every station in the simulation. Never skip the scored platform.
    const end=train.destinationIndex
    const calls=line.stops.map((_,i)=>i).filter(i=>
      i===start||i===end||((i-start)*dir>0&&(end-i)*dir>0&&
        (!train.stopIndices?.length||train.stopIndices.includes(i))))
    if(dir<0)calls.reverse()
    if(calls.every((i,k)=>option.stopIndices[k]===i))return stationRun(line,start,dir,option.id)
  }
  return stationRun(line,start,dir)
}

export function tripURL(base:string,plan:Journey,mode:LinkMode='map'){
  const {line,start,dir,service}=freeRun(plan)
  const url=new URL(base)
  url.username=url.password=url.hash=''
  url.search=new URLSearchParams({
    line:displayCode(line.code),from:String(start),dir:String(dir),
    service:service?.id??'local',lang:isEnglish()?'en':'ja'
  }).toString()
  if(mode!=='map')url.searchParams.set('mode',mode)
  return url.href
}

// A selection, G, exit or cancelled load all replace any direct-start
// intent. Only a fresh page load consumes the query.
export function reflectTrip(plan:Journey,mode:LinkMode='map'){
  try{
    const url=tripURL(location.href,plan,mode)
    if(url!==location.href)history.replaceState(history.state,'',url)
  }catch{ /* Sandboxed embeds may disable History. Copy still works. */ }
}
