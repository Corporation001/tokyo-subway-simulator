import {displayCode} from './identity.ts'
import {lineName,serviceType,stationName,tr} from './i18n.ts'
import {destIndex,type Journey} from './lines.ts'
import {serviceName} from './services.ts'
import type {Result} from './simulation.ts'
import {freeRun,tripURL,type LinkMode} from './trip-links.ts'

export function stopError(metres:number){
  const cm=Math.round(Math.abs(metres)*100)
  const offset=(cm/100).toFixed(2)+' m'
  if(!cm)return tr('0 cm（0.00 m）','0 cm (0.00 m)')
  const sign=metres<0?'−':'+'
  const distance=cm+' cm'
  const main=cm<100?distance:offset,other=sign+(cm<100?offset:distance)
  return tr(main+(metres<0?' 手前':' 超過')+'（'+other+'）',
    main+(metres<0?' short':' past the mark')+' ('+other+')')
}

export function stopDetails(result:Result){
  const points=result.score+tr('点',result.score===1?' pt':' pts')
  const assist=result.assisted?tr('ブレーキ補助あり','Brake assist on'):tr('ブレーキ補助なし','Brake assist off')
  const error=stopError(result.error)
  const label=result.corrected?tr('位置修正あり・修正前の誤差 ','Repositioned · original error '):tr('停車誤差 ','Stop error ')
  return {points,assist,error:label+error}
}

export function manualStops(mode:LinkMode,results:readonly Result[]){
  const stops=results.filter(r=>!r.automatic)
  const average=stops.length?Math.round(stops.reduce((n,r)=>n+r.score,0)/stops.length):0
  const last=results.at(-1)
  return {stops,average,last:mode==='drive'&&!last?.automatic?last:undefined}
}

export function tripShare(base:string,plan:Journey,mode:LinkMode,results:readonly Result[]=[]){
  const run=freeRun(plan)
  const {line,start,dir}=run
  const station=(i:number)=>stationName(line.stops[i])
  const title=displayCode(line.code)+' '+lineName(line.code)+' · '+serviceType(serviceName(run))
  const via=line.stops.some((st,i)=>i!==start&&st.name===line.stops[start].name)
    ?tr('（'+station(start+dir)+'方面）',' (via '+station(start+dir)+')'):''
  const rows=[title]
  const {last,stops,average}=manualStops(mode,results)
  const route=station(start)+via+' → '+station(destIndex(run))
  if(last){
    const {points,error,assist}=stopDetails(last)
    // Only the latest leg earned this score. The challenge retains the
    // original departure even when the player took over partway through.
    rows.push(station(last.from)+' → '+station(last.to)+tr('　手動運転',' · Manual drive'))
    rows.push(tr(station(last.to)+'の停車スコア ', 'Stop score at '+station(last.to)+' · ')+points,error,assist)
    if(stops.length>1){
      const assisted=stops.filter(r=>r.assisted).length,corrected=stops.filter(r=>r.corrected).length
      rows.push(tr('手動'+stops.length+'駅の平均 '+average+'点（補助あり'+assisted+'駅・位置修正'+corrected+'駅）',
        'Average across '+stops.length+' manual stops · '+average+' pts ('+assisted+' assisted, '+corrected+' repositioned)'))
    }
    rows.push(tr('同じ区間に挑戦','Try this drive')+' · '+route)
  }else{
    const action=mode==='platform'?tr('ホームで待つ','Wait on the platform'):
      mode==='drive'?tr('運転','Drive'):mode==='ride'?tr('乗車','Ride'):tr('路線マップ','Network map')
    rows.push(route+' · '+action)
  }
  if(plan.train)rows.push(tr('駅からのフリー走行リンク','Link starts a free run from the station'))
  return {title,text:rows.join('\n'),url:tripURL(base,run,mode)}
}
