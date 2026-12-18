import {lines,branches,isToei,mainCode,routeName,jp,jst,terminal,destIndex,type Network,type Journey,type Vehicle,type Feed,type Dir} from './lines.ts'
import {departures,stationRun,serviceName} from './services.ts'
import {icon,$,action,badge,escape,dataBadge,rowText,jstatus,prefs,operatorLabel,type Preferences} from './ui.ts'
import {displayLine,displayCode} from './identity.ts'
import {driveKeys} from './mascon.ts'
import {coverage,type Records} from './records.ts'
import {canToggleFullscreen,isStandalone} from './display.ts'
import {tr,isEnglish,stationName,place,lineName,operatorName,modelName,serviceType,statusMessage} from './i18n.ts'

const d=$<HTMLDialogElement>
export function modal(title:string,body:string,kind='',focus=true){
  const el=d('#modal')
  $('#dialog-title').textContent=title
  $('#dialog-content').innerHTML=body
  $('#dialog-content').scrollTop=0
  el.dataset.kind=kind
  if(!el.open)el.showModal()
  if(focus) $('button',el)?.focus({preventScroll:true})
}
export function lineList(net:Network,codes=branches,sel='',extra=false,records?:Records){
  const block=(display:string[])=>display.map(code=>{
    const l=net[code],label=displayLine(code)
    const subtitle=extra?tr(label.en,label.name):stationName(l.stops[0])+' − '+stationName(l.stops.at(-1)!)
    const progress=records&&coverage(records.lines[code])
    const status=progress?(progress.covered?
      tr(`踏破 ${progress.covered}/${progress.total} ・ 乗車 ${progress.ride} ・ 運転 ${progress.drive}`,
        `Covered ${progress.covered}/${progress.total} · Ridden ${progress.ride} · Driven ${progress.drive}`):
      records?.lines[code].metres?tr('途中から走行','Partial trip'):tr('未走行','Not yet travelled')):''
    return `<button class="list-row" data-line="${code}">${badge(l,l.code)}
    <span class="value"><strong>${routeName(l)}</strong><small>${subtitle}</small>
    ${progress?`<small class="line-progress ${progress.covered?'visited':''}">${status}</small>`:''}</span>
    <span class="sub">${modelName(l)}</span>${code===sel?icon('Check',18):icon('ChevronRight',15)}</button>`
  }).join('')
  const head=codes.filter(c=>!isToei(c)),tail=codes.filter(c=>isToei(c))
  const link=records?`<button class="link-row records-link" data-do="records">${icon('Trophy',16)}${tr('走行記録を見る','View my trips')}${icon('ChevronRight',15)}</button>`:''
  return link+(head.length?operatorHeading('G')+block(head.sort((a,b)=>branches.indexOf(mainCode(a))-branches.indexOf(mainCode(b)))):'')+
    (tail.length?operatorHeading('A')+block(tail):'')
}
function operatorHeading(code:string){
  const label=displayLine(code)
  return `<h3 class="operator-heading">${operatorLabel(code)}<small>${tr(label.operatorEn,label.operator)}</small></h3>`
}
export function stationRows(net:Network,code:string,indices:number[],current=-1){
  const l=net[code]
  return indices.map(i=>{
    const st=l.stops[i]
    const links=lines.filter(k=>k!==mainCode(code)&&net[k].stops.some(s=>s.name===st.name))
    const side=code==='E'&&st.code==='E28'?
      `<em>${i===0?tr('新宿西口側','via Shinjuku-nishiguchi'):tr('光が丘側','toward Hikarigaoka')}</em>`:''
    return `<button class="list-row station ${i===current?'here':''}" data-stop="${code},${i}">
    ${badge(l,st.code,'num')}<span class="value"><strong>${stationName(st)}${side}</strong><small lang="${tr('en','ja')}">${tr(st.en,st.name)}</small></span>
    <span class="transfers">${links.map(id=>badge(net[id],id,'mini')).join('')}</span>
    ${i===current?icon('Check',18):icon('ChevronRight',15)}</button>`
  }).join('')
}

// Use the same keys in either language. Accept macrons and typographic dashes
// as well as the ASCII spellings used by the station data.
function searchKey(value:string){
  return jp(value).normalize('NFD').replace(/[\u0300-\u036f\u2011-\u2015−'’]/gu,'').normalize('NFC')
}
export function search(net:Network,active:Journey){
  const title=tr('駅・路線を検索','Search stations and lines')
  const hint=tr(`例　銀座、${displayCode('G09')}、Shibuya`,`Ginza, ${displayCode('G09')}, Shibuya`)
  modal(title,`<div class="searchbox">${icon('Search',19)}<input id="query" type="search" autocomplete="off" spellcheck="false" placeholder="${hint}" aria-label="${tr('駅・路線の検索',title)}"></div><div id="matches"></div>`,'search',false)
  const field=$<HTMLInputElement>('#query')
  const list=$('#matches')
  function results(){
    const q=searchKey(field.value)
    if(!q){
      list.innerHTML=`<h3>${tr('主な駅','Major stations')}</h3>${[['G',8],['M',16],['G',0],['M',7],['G',15],['G',18],['M',24],['E',23],['Z',13]].map(([code,i])=>stationRows(net,String(code),[+i])).join('')}<h3>${tr('路線','Lines')}</h3>${lineList(net,branches,active.line.code,true)}`
      return
    }
    const matching=branches.filter(code=>{
      const line=net[code], label=displayLine(code)
      return [line.operator,line.name,line.en,line.model,modelName(line),label.operator,label.operatorEn,label.name,label.en]
        .some(value=>searchKey(value).includes(q)) || searchKey(code)===q || searchKey(label.short)===q
    })
    // Enter picks the first result. Put Shinjuku ahead of Nishi-shinjuku, for example.
    const full:string[]=[],partial:string[]=[]
    for(const line of Object.values(net))line.stops.forEach((st,i)=>{
      const keys=[st.name,st.en,st.code,displayCode(st.code)].map(searchKey)
      const exact=keys.includes(q)||keys[0]+'駅'===q||keys[1]+'station'===q
      if(exact||keys.some(k=>k.includes(q))||(keys[0]+'駅').includes(q)){
        const group=exact?full:partial
        group.push(stationRows(net,line.code,[i]))
      }
    })
    const stations=full.join('')+partial.join('')
    const exact = matching.filter(code=>{
      const label=displayLine(code)
      return [code,label.short,label.name,label.en].some(v=>searchKey(v)===q)
    })
    const other = matching.filter(code=>!exact.includes(code))
    list.innerHTML=lineList(net,exact,active.line.code,true)+(stations?`<h3>${tr('駅','Stations')}</h3>`+stations:'')+
      lineList(net,other,active.line.code,true)||`<p class="empty">${tr('一致する駅や路線がありません','No matching stations or lines.')}</p>`
  }
  field.oninput=results
  field.onkeydown=e=>{
    if(e.key==='Enter'&&!e.isComposing){
      e.preventDefault()
      $('button',list)?.click()
    }
  }
  results();field.focus()
}
export function stationDialog(net:Network,plan:Journey){
  const line=plan.line
  const switcher=line.code==='M'||line.code==='Mb'?`<div class="pills"><button data-branch="M" aria-pressed="${line.code==='M'}">${tr('荻窪 − 池袋','Ogikubo – Ikebukuro')}</button><button data-branch="Mb" aria-pressed="${line.code==='Mb'}">${lineName('Mb')}</button></div>`:''
  modal(routeName(line)+tr(' の出発駅',' · Starting station'),switcher+stationRows(net,line.code,line.stops.map((_,i)=>i),plan.start),'stations')
  $('.here')?.scrollIntoView({block:'center',behavior:'instant'})
}
export function directions(plan:Journey){
  const {line,start}=plan
  const list=([1,-1] as Dir[]).map(dir=>{
    if(terminal(line,dir)===start)return ''
    const run=stationRun(line,start,dir,plan.service?.id)
    const target=destIndex(run)
    const name=stationName(line.stops[target]), next=stationName(line.stops[run.service?.stopIndices[1]??start+dir])
    const km=Math.abs(line.stops[start].d-line.stops[target].d)/1000
    return `<button class="list-row" data-dir="${dir}">${badge(line,line.stops[target].code,'num')}
     <span class="value"><strong>${tr(name+'方面','Toward '+name)}</strong><small>${serviceType(serviceName(run))} · ${tr('次は '+next+'　·　'+km+' km','Next stop · '+next+' · '+km+' km to destination')}</small></span>
     ${plan.dir===dir?icon('Check',20):icon('ChevronRight',16)}</button>`
  }).join('')
  modal(tr('行き先を選択','Choose a direction'),`<h3>${tr(line.stops[start].name+' 発','From '+stationName(line.stops[start]))}</h3>${list}
  <button class="link-row" data-do="stations">${icon('MapPin',16)}${tr('出発駅を変更','Change starting station')}</button>`,'directions')
}
// The preview is a draft until the player confirms it. Selecting a departure
// never edits a feed vehicle, or the train waiting behind the map.
export function stoppingPattern(net:Network,initial:Journey,apply:(plan:Journey)=>void){
  const examples:[string,number,string][]=[['T',13,'rapid'],['S',0,'express'],['F',0,'express'],['A',6,'airport']]
  let draft=initial
  modal(tr('列車種別と停車駅','Service and stops'),`
    <div class="pattern-head"></div>
    <div class="pattern-scroll"><div class="pattern-routes"></div><div class="pattern-list"></div></div>
    <div class="pattern-footer"><button class="btn amber" id="apply-run"></button></div>`,'pattern')
  const head=$('.pattern-head'),routes=$('.pattern-routes'),list=$('.pattern-list')
  const render=(reset:boolean)=>{
    const {line,start,dir}=draft,choices=departures(line,start,dir)
    const choice=draft.service??choices[0],calls=choice.stopIndices
    const end=calls.at(-1)!,count=Math.abs(end-start)+1,skip=count-calls.length
    const from=stationName(line.stops[start]),to=stationName(line.stops[end])
    const type=serviceType(choice.type)
    head.innerHTML=`<div class="pattern-route">${badge(line)}<div><small>${routeName(line)} · ${tr('フリー走行','Free play')}</small>
      <strong>${from} <span>${tr('から','to')}</span> ${to}</strong></div></div>
      <div class="pattern-tabs">${choices.map(o=>`<button data-run="${o.id}" aria-pressed="${o.id===choice.id}">${serviceType(o.type)}</button>`).join('')}</div>
      <div class="pattern-count" aria-live="polite">${tr('停車 '+calls.length+'駅（出発駅を含む） · 通過 '+skip+'駅',calls.length+' stops incl. origin · '+skip+' skipped')}</div>`
    list.style.setProperty('--pattern',line.color)
    list.innerHTML=Array.from({length:count},(_,i)=>{
      const index=start+i*dir,s=line.stops[index],call=calls.includes(index)
      const state=i===0?tr('出発','From'):index===end?tr('終点','Last stop'):call?tr('停車','Stop'):tr('通過','Pass')
      return `<div class="pattern-stop${call?'':' skip'}"><i></i><small>${displayCode(s.code)}</small><b>${stationName(s)}</b><span>${state}</span></div>`
    }).join('')
    $('#apply-run').textContent=tr(type+'に決定','Use '+type)
    if(reset){
      routes.innerHTML=`<details ${choices.length===1?'open':''}><summary>${tr('快速・急行の区間を選ぶ','Try an express route')}</summary>
        ${choices.length===1?`<p>${tr('この駅・方面は各駅停車のみです。次の区間からも出発できます。','Only local trains start here in this direction. Try one of these trips.')}</p>`:''}
        ${examples.map(([code,index,id],i)=>{
          const l=net[code],example=stationRun(l,index,1,id)
          return `<button data-sample="${i}">${badge(l)}<span>${stationName(l.stops[index])} – ${stationName(l.stops[destIndex(example)])}</span><b>${serviceType(serviceName(example))}</b></button>`
        }).join('')}</details>`
    }else{
      $('details',routes).removeAttribute('open')
      $('button[aria-pressed=true]',head).focus({preventScroll:true})
    }
    $('.pattern-scroll').scrollTop=0
  }
  head.onclick=e=>{
    const id=(e.target as HTMLElement).closest<HTMLElement>('[data-run]')?.dataset.run
    if(!id)return
    draft=stationRun(draft.line,draft.start,draft.dir,id)
    render(false)
  }
  routes.onclick=e=>{
    const value=(e.target as HTMLElement).closest<HTMLElement>('[data-sample]')?.dataset.sample
    if(value===undefined)return
    const [code,start,id]=examples[Number(value)]
    draft=stationRun(net[code],start,1,id)
    render(true)
    $('button[aria-pressed=true]',head).focus({preventScroll:true})
  }
  $('#apply-run').onclick=()=>apply(draft)
  render(true)
}
export function serviceDialog(net:Network,feed?:Feed,checking=false){
  const part=(codes:string[])=>codes.map(c=>{
    const line=net[c],status=feed?.lines[c]
    const count=feed?.trains.filter(t=>t.line===c).length
    const time=status?.updatedAt?jst(status.updatedAt):''
    const source=!time?'':status?.source==='metro'?tr('　'+time+' 確認',' · Checked '+time):tr('　'+time+' 更新',' · Updated '+time)
    const positions=count?tr('位置情報 ','')+trainCount(count)+tr('',' tracked'):
      status?.closed?tr('運転終了','Service ended'):tr('列車位置の配信なし','No position data')
    return `<button class="list-row service" data-service="${c}">${badge(line)}<span class="value"><strong>${routeName(line)}</strong>
    <small>${escape(statusMessage(status))}${escape(source)}</small></span>
    <span class="aside">${jstatus(status)}<small>${positions}</small></span>${icon('ChevronRight',14)}</button>`
  }).join('')
  const checked=feed?tr('最終照会　','Last checked ')+jst(feed.now)+' JST':checking?tr('接続を確認しています','Checking connection…'):tr('未接続 · 駅からの乗車と運転は可能です','Offline · You can start from a station')
  const refresh=tr('再取得','Refresh')
  modal(tr('運行状況','Service status'),`<div class="caption">${icon('Radio',16)}<span>${checked}</span><button data-do="refresh" title="${refresh}" aria-label="${refresh}">${icon('RefreshCw',16)}</button></div>
    ${operatorHeading('G')}${part(lines.filter(k=>!isToei(k)))}${operatorHeading('A')}${part(lines.filter(isToei))}
    <p class="note">${tr('事業者名と路線名は架空です。運行状況と列車位置は別の情報です。遅れや運休の範囲は公式発表をご確認ください。','Operator and line names are fictional. Service updates and train positions come from separate feeds. Check official notices for delays and suspensions.')}</p>
    <button class="link-row" data-do="credits">${icon('Info',17)}${tr('配信元・推定方法','Data sources and estimates')}</button>`,'status')
}
function trainCount(n:number){
  return isEnglish()?n+(n===1?' train':' trains'):n+' 本'
}
export function trainRows(net:Network,ts:Vehicle[],selected?:Vehicle){
  return ts.map(t=>{
    const line=net[t.line]
    if(!line?.stops[t.from])return ''
    const end=t.from===t.destinationIndex
    const late=t.delay&&t.delay>=60?`<em class="late">+${Math.round(t.delay/60)}${tr('分',' min')}</em>`:''
    const destination=escape(place(t.destination))
    return `<button data-vehicle="${escape(t.id)}" class="list-row train-row ${selected?.id===t.id?'here':''}">${badge(line,t.line)}
      <span class="value"><strong>${tr(destination+'行','To '+destination)} <em>${escape(serviceType(t.type))}</em></strong><small>${rowText(t,line)} ${end?tr('・終着','· Final stop'):''}${late}</small></span>
      <span class="aside"><small>${escape(t.number)}</small>${dataBadge(t)}</span>${icon('ChevronRight',15)}</button>`
  }).join('')
}
export function trainDialog(net:Network,plan:Journey,ts:Vehicle[],filter?:string){
  const code=filter??plan.line.code
  const list=ts.filter(t=>code==='live'?t.basis==='live':t.line===code)
  const source=list[0]?.basis
  const hasActual=list.some(t=>t.basis==='live')
  const mixed=hasActual&&list.some(t=>t.basis==='timetable')
  const text=!list.length?tr('現在、選択できる列車はありません。出発駅を指定して乗車・運転できます。','No trains are available right now. Choose a starting station to ride or drive.'):
    hasActual?tr('駅・駅間の情報をもとに現在位置を補間しています。','We interpolate train positions from reports at and between stations.')+
      (mixed?tr(lineName(code)+'の一部に時刻表推定を含みます。',' Some positions on the '+lineName(code)+' are timetable estimates.'):''):
    source==='timetable'?tr('公開時刻表の停車時刻から推定した列車です。','Train positions are estimated from published timetables.'):
    tr('公表本数や過去の運行統計から推定した列車です。実際の列車番号・位置とは異なります。','Estimates use service frequencies and historical statistics. Train numbers and positions differ from actual services.')
  const live=tr(operatorName('A')+' 4 路線　実データのみ','Live · '+operatorName('A')+' (4 lines)')
  modal(tr('列車を選択','Train list'),`<div class="select-line"><select id="train-filter" aria-label="${tr('列車を路線で絞り込み','Filter trains by line')}">
    <option value="live">${live}</option>${branches.map(k=>`<option value="${k}" ${code===k?'selected':''}>${displayCode(k)}${tr('　',' · ')}${routeName(net[k])}</option>`).join('')}
    </select>${icon('ChevronDown',15)}<span>${trainCount(list.length)}</span></div>
    <p class="note">${text}</p>
    ${trainRows(net,list.sort((a,b)=>a.from-b.from||b.dir-a.dir),plan.train)}`,'trains')
  $<HTMLSelectElement>('#train-filter').onchange=e=>trainDialog(net,plan,ts,(e.target as HTMLSelectElement).value)
}
export function settings(){
  const pills=(key:keyof Preferences,opts:[string,string][])=>`<div class="pills">${opts.map(([v,k])=>`<button data-pref="${key}" data-val="${v}" aria-pressed="${String(prefs[key])===v}">${k}</button>`).join('')}</div>`
  const toggle:[string,string][]=[['true',tr('あり','On')],['false',tr('なし','Off')]]
  const volume=tr('音量','Volume')
  modal(tr('設定','Settings'),`
    <h3>${volume}</h3><div class="slider">${action('sound','Volume2',tr('サウンド','Sound'),20,'sound')}<input type="range" aria-label="${volume}" data-range="volume" min="0" max="100" value="${Math.round(prefs.volume*100)}"><span id="vol-val">${Math.round(prefs.volume*100)}%</span></div>
    <h3>${tr('マスコン','Master controller')}</h3>${pills('mascon',[['slider',tr('縦スライダー','Vertical slider')],['buttons',tr('ボタン','Buttons')]])}
    <h3>${tr('力行キー','Power keys')}</h3>${pills('powerKey',[
      ['down',driveKeys.down.power.label+tr('（手前）',' · Pull')],
      ['up',driveKeys.up.power.label+tr('（従来）',' · Classic')]
    ])}
    <p class="note">${tr('縦スライダーでは、運転台のハンドルも直接つかめます。キー設定にかかわらず、下で力行、上で制動です。','With the slider, you can also drag the handle in the cab. Both move down for power and up to brake, regardless of the keys.')}</p>
    <h3>${tr('手動運転のブレーキ補助','Brake assist in Drive mode')}</h3>${pills('assist',toggle)}
    <p class="note">${tr('補助を有効にすると、カーブや駅の手前で自動的に減速します。発車・力行・ドアは手動です。','Brake assist slows the train before curves and stations. You still control departures, power and doors.')}</p>
    <h3>${tr('グラフィック','Graphics')}</h3>${pills('quality',[['auto',tr('自動','Auto')],['high',tr('高画質','High')],['low',tr('軽量','Low')]])}
    <h3>${tr('地上の光','Outdoor lighting')} <span id="light-state" role="status"></span></h3>${pills('light',[['real',tr('東京の時刻','Tokyo time')],['day',tr('昼','Day')],['dusk',tr('夕方','Dusk')],['night',tr('夜','Night')]])}
    <h3>${tr('走行時の揺れ','Camera shake')}</h3>${pills('shake',toggle)}
    <button class="link-row" data-do="help">${icon('CircleHelp',17)}${tr('遊び方と操作','How to play')}</button>
    <button class="link-row" data-do="credits">${icon('Info',17)}${tr('データ出典・ライセンス','Data sources and licenses')}</button>`,'settings')
}
export function help(){
  const {power,brake}=driveKeys[prefs.powerKey]
  modal(tr('遊び方と操作','How to play'),`<div class="guide">
    <h3>${tr('ホーム画面から遊ぶ','Play from your home screen')}</h3>
    <p id="install-guide">${isStandalone()?tr(
      'アドレスバーのないアプリ画面で起動しています。プレイには通信が必要です。',
      'You are playing in an app window without an address bar. An internet connection is required.'):tr(
      'iPhoneはSafariの共有メニューで「ホーム画面に追加」を選び、「Webアプリとして開く」があればオンにします。AndroidやPCではブラウザの「アプリをインストール」から追加できます。プレイには通信が必要です。',
      'On iPhone, use Share in Safari, then Add to Home Screen. Turn on Open as Web App if shown. On Android or desktop, choose Install app in a supported browser. An internet connection is required.')}</p>
    <h3>${tr('駅ホームと乗換','Platforms & transfers')}</h3><p>${tr(
      '地図で「ホームで待つ」を選ぶか、停車して扉が開いたら「降りる」または E。立っているときは移動パッドや WASD で歩き、ドラッグで周りを見ます。開いた扉を歩いて通ると乗り降りできます。',
      'Choose Wait on platform on the map, or tap Get off or press E while the train doors are open. Drag to look around. Use the pad or WASD while standing and walk through an open door to board or leave.')}</p>
    <p>${tr(
      'ホームの列車はゲーム内ダイヤです。T で時間倍率、N で待ち時間を進め、R で線路を向きます。停車・開扉後は E で乗車、C で運転。通過列車には乗れません。ベンチの近くでは B で座る・立つを切り替えます。',
      'Platform services are simulated. T changes the speed, N skips the wait and R faces the tracks. Once the doors open, E boards and C takes the controls. Nonstop trains cannot be boarded. Press B near a bench to sit or stand.')}</p>
    <p>${tr(
      '島式ホームでは反対側まで歩くか X で移動。駅名や「乗換」を押すか L で、階段からの方面変更や接続路線を選びます。G で地図を開いている間はホームの時間も止まります。',
      'Walk across an island platform or press X. Tap the station name or Transfer, or press L, to change direction via the stairs or move to a connecting line. G pauses the platform while you check the map.')}</p>
    <h3>${tr('出発する','Plan a trip')}</h3><p>${tr(
      '路線や地図上の駅を選び、出発駅と行き先を設定します。動いている列車は地図の矢印か「列車一覧」から選べます。乗り込んだ後の走行はシミュレーションです。',
      'Choose a line or a station on the map, then set your starting station and direction. To board a train already in service, select an arrow on the map or open the Train list. Once you board, the simulator takes over.')}</p>
    <h3>${tr('快速・急行に乗る','Ride a rapid or express')}</h3><p>${tr(
      '地図の「種別・停車駅」で出発駅と方面に合う列車を選べます。東陽町発の快速など、通過運転を試せる例もあります。通過駅ではドアを開けず、次の停車駅で止めてください。走行中は左上の駅名か L で停車駅を確認できます。',
      'Open Service & stops on the map to see the choices for your starting station and direction, or try a sample trip such as the Rapid from Toyocho. Keep the doors closed through skipped stations. Tap the station name at the top left or press L to check where to stop.')}</p>
    <h3>${tr('乗車する','Ride')}</h3><p>${tr(
      '自動運転で各停車駅に止まります。ドラッグで見回し、視点ボタンで客室・窓際・運転台・車外・前面を切り替えられます。客室では右上の矢印で号車を移り、「座る」で着席。立っているときは W・A・S・D で車内を歩けます。',
      'The train stops automatically at each scheduled stop. Drag to look around. Switch between Cab, Interior, Window, Exterior and Front views. In Interior view, use the arrows at the top right to change cars. Select Sit to take a seat, or walk with W, A, S and D while standing.')}</p>
    <h3>${tr('実位置を参照する','Follow a live train')}</h3><p>${tr(
      '実データの列車から乗車した場合、等速の自動運転では駅・駅間の情報を参照し、巡航速度や停車時間を調整します。実際の位置と差が開いた場合や配信が途切れた場合は、シミュレーションを続けます。',
      'When you ride a live train at 1× speed, position reports help the simulator adjust cruising speed and time at stations. If the feed drops out or the two positions drift too far apart, the ride continues independently.')}</p>
    <h3>${tr('撮影する','Take a screenshot')}</h3><p>${tr(
      '事業者名・路線名・記号は架空です。H キーか目のボタンで操作パネルを隠せます。右下の「非公式・個人制作」を押すと操作パネルが再表示されます。',
      'Operator names, line names and symbols are fictional. Press H or select the eye icon to hide the controls. Select “Unofficial fan project” at the bottom right to bring them back.')}</p>
    <h3>${tr('運転する','Drive')}</h3><p>${tr(
      'ドアを閉め、画面右上の「発車準備完了」を確認してから力行します。目安速度に達したら惰行へ。駅の手前では目安速度まで減速し、停止位置の前後 1.25 m 以内で停車してドアを開けます。',
      'Close the doors and wait for “Ready to depart” at the top right. Apply power, then coast when you reach the target speed. Slow down as the target speed drops. Look for the black STOP sign with a colored stripe. The distance beside the station name counts down to your stopping point. Stop within 1.25 m of it, then open the doors.')}</p>
    <p>${tr(
      '縦スライダーでは、画面右端のつまみか運転台の握りを下に引くと力行、上に押すと制動です。指を離すとその位置を保ちます。右端の目盛りを押しても段を選べます。設定でボタン操作と従来のキー配置を選べます。',
      'In slider mode, drag the slider or the handle in the cab down for power and up to brake. The handle stays where you release it. You can also tap a notch on the slider. Buttons and classic keys are available in Settings.')}</p>
    <p>${tr(
      '閉扉中にもう一度ドアボタンか Space を押すと、途中から開き直します。「警笛」か K を長押しすると、離すまで鳴ります。',
      'During closing, press the door button or Space again to reopen the doors. Hold the Horn button or K to sound the horn, then release it to stop.')}</p>
    <div class="keys">${[
      ['ドア開閉・再開扉','Open, close or reopen doors','Space'],['警笛','Horn','K'],['力行側へ','More power',power.label],['ブレーキ側へ','More braking',brake.label],
      ['惰行に戻す','Coast','N'],['非常ブレーキ','Emergency brake','B'],['視点を切り替え','Change view','V / 1–5'],
      ['見回し・ズーム','Look around or zoom',tr('ドラッグ・ホイール','Drag / scroll')],['視点を戻す','Reset view','R'],
      ['乗車と運転を交代','Switch between Ride and Drive','C'],['速度倍率を変更','Change simulation speed','T'],
      ['停車駅・路線の高低差','Stops and elevation profile','L'],['運行マップと走行を切り替え','Toggle network map','G'],
      ['一時停止・再開','Pause or resume','P'],['HUD を隠す','Toggle HUD','H'],['音のオン・オフ','Mute or unmute','M'],
      ['メニュー','Menu','Esc']
    ].map(([ja,en,key])=>`<div><span>${tr(ja,en)}</span><kbd>${key}</kbd></div>`).join('')}
      <div id="fullscreen-key" ${canToggleFullscreen()?'':'hidden'}><span>${tr('全画面','Toggle full screen')}</span><kbd>F</kbd></div></div>
    <p>${tr('運転に慣れるまでは、設定の「ブレーキ補助」を使えます。乗り過ごした場合は停止位置の修正を選択してください。','While you learn to drive, try Brake assist in Settings. If you overshoot the marker, choose Adjust stop.')}</p>
    <button class="link-row" data-do="credits">${icon('Info',17)}${tr('データについて','About the data')}</button></div>`,'help')
}
export function credits(){
  const version=$<HTMLMetaElement>('meta[name="application-version"]').content
  const link=(url:string,label:string)=>`<a target="_blank" rel="noreferrer" href="${url}">${label}</a>`
  const metro=link('https://www.tokyometro.jp/unkou/',tr('東京メトロ公式','Tokyo Metro’s official service updates'))
  const odpt=link('https://api-public.odpt.org/','ODPT')
  const cc=link('https://creativecommons.org/licenses/by/4.0/deed.ja','CC BY 4.0')
  const rail=link('https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html',tr('国土数値情報（鉄道データ）2025年度版','National Land Numerical Information railway data (2025)'))
  const osm=link('https://www.openstreetmap.org/copyright','© OpenStreetMap contributors')
  const odbl=link('https://opendatacommons.org/licenses/odbl/1-0/','ODbL 1.0')
  const dem=link('https://maps.gsi.go.jp/development/demtile.html',tr('国土地理院の標高タイル（DEM10B）','DEM10B elevation tiles'))
  const toei=link('https://www.kotsu.metro.tokyo.jp/about/service/aramashi2025/?pNo=14','東京都交通局『都営交通のあらまし2025』')
  const polyHaven=link('https://polyhaven.com/','Poly Haven')
  const freesound=link('https://freesound.org/','Freesound')
  modal(tr('データ出典・ライセンス','Data sources and licenses'),`<div class="guide">
    <h3>${tr('非公式・個人制作','Unofficial fan project')} · v${escape(version)}</h3>
    <p>${tr(
      '鉄道事業者とは関係のない個人制作のシミュレーターです。ゲーム内の事業者名・路線名・記号は架空です。駅名や経路は東京の地下鉄に基づいています。データ提供元と資料名は正式名称で記載しています。',
      'This independent simulator has no affiliation with any railway operator. It uses fictional operators, line names and symbols. Station names and routes follow Tokyo’s subway network. These credits use the official names of data providers and sources.')}</p>
    <h3>${tr('運行情報','Service information')}</h3>
    <p>${tr(
      `東京メトロの運行状態は${metro}の発表を参照。東京メトロの個別列車位置は配信を受けていません。通常は公表本数や過去の運行統計から推定しています。`,
      `Service status comes from ${metro}. The simulator receives no individual train positions from Tokyo Metro. By default, it estimates them from service frequencies and historical statistics.`)}</p>
    <p>${tr(
      `都営の運行情報・位置は東京都交通局・公共交通オープンデータ協議会（${odpt}、${cc}、加工）。駅・駅間情報を補間し、非配信区間・欠測時は時刻表から推定します。`,
      `Toei service and position data are adapted from the Tokyo Metropolitan Bureau of Transportation and the Association for Open Data of Public Transportation (${odpt}, ${cc}). The simulator interpolates reports at and between stations and uses timetables to fill gaps in coverage.`)}</p>
    <h3>${tr('線路・駅・地図','Tracks, stations and maps')}</h3>
    <p>${tr(
      `国土交通省「${rail}」を加工（CC BY 4.0）。${osm}（${odbl}）。Geofabrik・OpenFreeMap・OpenMapTiles。`,
      `Adapted from ${rail} by Japan’s Ministry of Land, Infrastructure, Transport and Tourism (CC BY 4.0). Map data ${osm} (${odbl}). Additional sources include Geofabrik, OpenFreeMap and OpenMapTiles.`)}</p>
    <p>${tr(
      `地表標高は${dem}を加工。都営の駅の深さ・ホーム形式は${toei}を参照。駅間勾配と東京メトロの大部分の深さは推定です。`,
      `Ground elevations come from the Geospatial Information Authority of Japan’s ${dem}. Toei station depths and platform layouts follow the bureau’s 2025 guide, <span lang="ja">${toei}</span>. Gradients between stations and most Tokyo Metro station depths are estimates.`)}</p>
    <p>${tr(
      '上下線ごとの地図上の距離を走行に使い、経路案内には営業キロを使用。各駅の内装、ホーム形状、車両、音響等は公開資料を参考にした独自の再現です。行き先が他社線内の列車は地下鉄の境界駅までを走ります。号車は進行方向の先頭から数えます。',
      'The simulation uses mapped track lengths for each direction. Route information uses official distances. Station interiors, platforms, trains and sounds are original recreations based on public sources. Through trains run as far as the subway boundary. Cars are numbered from the front in the direction of travel.')}</p>
    <h3>${tr('素材','Art, audio and software')}</h3>
    <p>${tr(
      `マテリアル・HDR環境画像は${polyHaven}（CC0）。駅の広告や建物の外壁には生成したイメージを使っています。Inter、Noto Sans JP、Barlow Condensed、Lucide、Three.js を使用しています。`,
      `Materials and HDR environments come from ${polyHaven} (CC0). Station ads and building façades use generated imagery. The simulator uses Inter, Noto Sans JP, Barlow Condensed, Lucide and Three.js.`)}</p>
    <p>${tr(
      `日比谷線などの環境録音は manuke、RutgerMuller、LamaMakesMusic による ${freesound} の CC0 素材を加工し、速度と操作に同期した合成音を重ねています。`,
      `Ambient sounds from the Hibiya Line and other locations use edited CC0 recordings by manuke, RutgerMuller and LamaMakesMusic on ${freesound}. Synthesized sounds respond to train speed and your controls.`)}</p>
    <p class="note">${tr('非公式のシミュレーターです。実際の乗り換えや運行判断には各社の公式案内をご確認ください。','This simulator is unofficial. For real journeys, check the operators’ travel and service information.')}</p></div>`,'credits')
}
