import {modal} from './dialogs.ts'
import {isEnglish,lineName,serviceType,stationName,tr} from './i18n.ts'
import {branches,home,sign,type Journey,type Line,type Network} from './lines.ts'
import {coverage,historyLimit,type Best,type Entry,type Leg,type LineStats,type RecordBook,type Records} from './records.ts'
import {departures,stationRun} from './services.ts'
import {$,badge,escape,icon} from './ui.ts'

const km=(m:number)=>(m/1000).toLocaleString(isEnglish()?'en':'ja',{minimumFractionDigits:2,maximumFractionDigits:2})+' km'
const points=(n:number)=>n+tr('点',n===1?' pt':' pts')
function precision(m:number){
  const a=Math.abs(m)
  if(a>=1)return a.toFixed(2)+' m'
  if(a>0&&a<.001)return '<0.1 cm'
  return Number((a*100).toFixed(1))+' cm'
}
const stop=(line:Line,i:number)=>escape(stationName(line.stops[i]))
const pair=(line:Line,from:number,to:number)=>stop(line,from)+' → '+stop(line,to)
const name=(line:Line)=>escape(lineName(line.code))
const choice=(code:string,from:number,dir:number,service='local')=>`data-record-select="${code},${from},${dir},${service}"`
const replay=(line:Line,item:Entry|Leg)=>choice(line.code,item.from,sign(item.to-item.from),item.service)
const pickLine=(line:Line)=>{
  const {start,dir}=home(line)
  return `<button class="record-pick" ${choice(line.code,start,dir)} aria-label="${name(line)} · ${tr('地図で選択','Select on map')}">${icon('MapPin',16)}${tr('選択','Select')}</button>`
}
function service(line:Line,item:Entry|Leg){
  const opt=departures(line,item.from,sign(item.to-item.from)).find(s=>s.id===item.service)
  return escape(serviceType(opt?.type??'各駅停車'))
}

function progress(stats:LineStats){
  const {covered,total,ride,drive}=coverage(stats)
  const ticks=stats.ride.map((v,i)=>`<i class="${v?'ridden ':''}${stats.drive[i]?'driven':''}"></i>`).join('')
  return `<span class="record-track" aria-hidden="true">${ticks}</span>
    <span class="track-count"><span>${tr('乗車','Ridden')} ${ride}</span><span>${tr('運転','Driven')} ${drive}</span>
    <strong>${covered===total?icon('CircleCheck',14):''}${covered} / ${total} ${tr('区間','sections')}</strong></span>`
}

const aid=(on:boolean)=>on?tr('補助あり','Assisted'):tr('補助なし','Unassisted')
function compactBests(stats:LineStats|Leg){
  return [stats.manual,stats.assisted].map((b,i)=>b.score&&b.error?
    `<span class="record-best">${icon('Trophy',13)}${aid(i===1)} <b>${points(b.score.score)}</b> · ${escape(precision(b.error.error))}</span>`:'').join('')
}
function marks(line:Line,best:Best,assisted:boolean){
  return `<div class="record-marks"><strong>${aid(assisted)}</strong>${(['score','error'] as const).map(k=>{
    const item=best[k],label=k==='score'?tr('最高得点','Top score'):tr('最小誤差','Best accuracy')
    if(!item)return `<span>${label}<b>—</b></span>`
    const amount=k==='score'?points(item.score):escape(precision(item.error))
    return `<button ${replay(line,item)} title="${pair(line,item.from,item.to)}">${label}<b>${amount}</b><small>${stop(line,item.to)} ${icon('ChevronRight',12)}</small></button>`
  }).join('')}</div>`
}

function recentRow(net:Network,item:Entry){
  const line=net[item.code]
  const date=new Date(item.at).toLocaleString(isEnglish()?'en-GB':'ja-JP',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
  const mode=item.automatic?tr('乗車','Ride'):tr('運転','Drive')+' · '+aid(item.assisted)
  const score=item.automatic?'':`<span class="record-score">${points(item.score)} · ${item.corrected?tr('位置修正','Repositioned'):escape(precision(item.error))}</span>`
  return `<button class="recent-entry" ${replay(line,item)}>${badge(line)}
    <span><small>${name(line)} · ${service(line,item)} · ${escape(date)}</small>
    <strong>${pair(line,item.from,item.to)}</strong>
    <small>${mode}${item.partial?tr('・途中から',' · Partway'):''} · ${km(item.metres)}</small>${score}</span>${icon('MapPin',17)}</button>`
}

function summary(data:Records){
  let metres=0,stops=0,done=0,total=0
  for(const line of Object.values(data.lines)){
    const c=coverage(line)
    metres+=line.metres;stops+=line.drives;done+=c.covered;total+=c.total
  }
  return `<div class="record-summary">
    <div>${tr('累計走行距離','Distance')}<strong>${km(metres)}</strong></div>
    <div>${tr('運転停車','Manual stops')}<strong>${stops}</strong></div>
    <div>${tr('踏破区間','Sections')}<strong>${done} <small>/ ${total}</small></strong></div>
  </div>`
}

function overview(net:Network,data:Records){
  const order=[...branches.filter(k=>k!=='Mb')]
  order.splice(order.indexOf('M')+1,0,'Mb')
  const codes=[...new Set([...data.recent.map(item=>item.code),...order])]
  const complete=codes.filter(k=>{
    const c=coverage(data.lines[k])
    return c.covered===c.total
  }).length
  return (data.recent.length?
    `<h3>${tr('前回の区間','Last section')}</h3>${recentRow(net,data.recent[0])}`:
    `<p class="record-note">${tr('最初の駅に着くと、ここに記録が残ります。気になる路線を選んで出発しましょう。','Your first arrival will appear here. Choose a line to start exploring.')}</p>`)+
    `<h3>${tr('踏破した路線','Lines completed')}　${complete} / ${codes.length}</h3>`+
    codes.map(code=>{
      const line=net[code],stats=data.lines[code]
      return `<div class="record-line">
        <button data-record-line="${code}">${badge(line)}<span><strong>${name(line)}</strong>
        ${progress(stats)}${compactBests(stats)}</span>${icon('ChevronRight',15)}</button>${pickLine(line)}</div>`
    }).join('')
}

function details(line:Line,stats:LineStats){
  const arrow=(mask:number)=>['–','→','←','↔'][mask]
  const calls=stats.legs.slice().sort((a,b)=>a.from-b.from||a.to-b.to).map(item=>
    `<button class="record-call" ${replay(line,item)}><span>
      <strong>${pair(line,item.from,item.to)}</strong><small>${service(line,item)} · ${km(item.metres)}</small>
      <small>${tr('乗車','Rides')} ${item.rides} · ${tr('運転停車','Manual stops')} ${item.drives}</small>
      ${compactBests(item)}</span>${icon('MapPin',16)}</button>`).join('')
  const edges=stats.ride.map((v,i)=>{
    const d=stats.drive[i],forward=(v|d)!==2
    return `<button class="record-edge" ${choice(line.code,forward?i:i+1,forward?1:-1)}>
      <span>${stop(line,i)} — ${stop(line,i+1)}</span>
      <b class="${v?'ridden':''}">${arrow(v)}</b><b class="${d?'driven':''}">${arrow(d)}</b></button>`
  }).join('')
  return `<div class="record-route">${badge(line)}<strong>${name(line)}</strong>${pickLine(line)}</div>
    ${progress(stats)}
    <p class="record-note">${km(stats.metres)} · ${tr('乗車','Rides')} ${stats.rides} · ${tr('運転停車','Manual stops')} ${stats.drives}</p>
    <h3>${tr('路線の自己ベスト','Line personal bests')}</h3>
    ${marks(line,stats.manual,false)}${marks(line,stats.assisted,true)}
    ${calls?`<h3>${tr('停車区間別の記録','Trips by stopping pattern')}</h3>${calls}`:''}
    <h3>${tr('駅間ごとの踏破','Section coverage')}</h3>
    <div class="record-edge key"><span>${tr('矢印は走行方向','Arrows show direction')}</span><b>${tr('乗車','Ride')}</b><b>${tr('運転','Drive')}</b></div>
    ${edges}`
}

type Page='lines'|'recent'|'detail'
export function recordPanel(net:Network,data:Records,page:Page,code:string){
  if(page==='detail')return `<button class="record-back" data-record-page="lines">${icon('ChevronLeft',16)}${tr('路線別に戻る','All lines')}</button>`+details(net[code],data.lines[code])
  const content=page==='lines'?overview(net,data):
    `<p class="record-note">${tr(`直近${historyLimit}件まで。区間を選ぶと地図で開きます。`,`Up to ${historyLimit} arrivals. Select a trip to open it on the map.`)}</p>`+
    (data.recent.map(item=>recentRow(net,item)).join('')||`<p class="empty">${tr('まだ走行履歴がありません。','No trips yet.')}</p>`)
  return `${summary(data)}
    <div class="record-tabs">
      <button data-record-page="lines" aria-pressed="${page==='lines'}">${icon('Route',16)}${tr('路線別','Lines')}</button>
      <button data-record-page="recent" aria-pressed="${page==='recent'}">${icon('History',16)}${tr('最近の走行','Recent trips')}</button>
      <button data-record-clear aria-label="${tr('走行記録を消去','Clear trip records')}" title="${tr('走行記録を消去','Clear trip records')}">${icon('Trash2',16)}</button>
    </div>${content}`
}

export function openRecords(net:Network,book:RecordBook,select:(plan:Journey)=>void,cleared:()=>void){
  const title=tr('走行記録','My trips')
  const render=(page:Page,code='G',message='')=>{
    const data=book.read()
    const status=book.temporary?tr('端末に保存できないため、このタブを閉じると新しい記録は消えます。','Storage unavailable. New trips last only in this tab.'):message
    modal(title,`<div id="record-view">
      ${status?`<p class="record-notice" role="status">${status}</p>`:''}
      ${recordPanel(net,data,page,code)}
      <p class="record-note record-foot">${tr('このブラウザだけに保存します。上下どちらかの走行で踏破となり、通過駅も含めます。自動運転と位置修正は自己ベストの対象外です。','Stored in this browser only. Either direction counts, including stations passed. Automatic stops and repositioning do not earn personal bests.')}</p>
    </div>`,'records')
    $('#record-view').onclick=event=>{
      const b=(event.target as HTMLElement).closest('button')
      if(!b)return
      const {recordPage,recordLine,recordSelect,recordClear}=b.dataset
      if(recordPage){
        render(recordPage as Page)
        $(`[data-record-page="${recordPage}"]`)?.focus({preventScroll:true})
      }else if(recordLine)render('detail',recordLine)
      else if(recordSelect){
        const [key,start,dir,serviceId]=recordSelect.split(',')
        select(stationRun(net[key],Number(start),sign(Number(dir)),serviceId))
      }else if(recordClear!==undefined){
        modal(tr('走行記録を消去しますか？','Clear trip records?'),`<p class="note">
          ${tr('このブラウザの走行履歴、踏破状況、累計、自己ベストがすべて消えます。元に戻せません。言語や操作、画質の設定は残ります。','This permanently deletes your trip history, coverage, totals and personal bests in this browser. Language, controls and graphics settings are kept.')}</p>
          <div class="record-confirm"><button class="btn light" data-record-cancel>${tr('キャンセル','Cancel')}</button>
          <button class="btn" data-record-erase>${tr('記録を消去','Delete records')}</button></div>`,'clear-records')
        $('[data-record-cancel]').focus()
        $('[data-record-cancel]').onclick=()=>render(page,code)
        $('[data-record-erase]').onclick=()=>{
          const ok=book.clear()
          cleared()
          if(ok)render('lines','G',tr('走行記録を消去しました。','Trip records cleared.'))
          else modal(title,`<p class="note" role="alert">${tr('このタブの記録を消去しました。端末の保存領域にアクセスできず、以前の記録が残っている可能性があります。','Records in this tab were cleared. Browser storage could not be accessed, so older records may remain.')}</p>`,'clear-records')
        }
      }
    }
  }
  render('lines')
}
