import type {Course,Platform,TrackStop} from './course.ts'
import type {Boarding,PlatformLane,PlatformTimings} from './platform.ts'
import type {Journey,Network} from './lines.ts'
import {destName,jst} from './lines.ts'
import {lineName,place,serviceType,stationName,tr} from './i18n.ts'
import {interchanges} from './interchanges.ts'
import {PlatformView} from './scene/platform-view.ts'
import {action,badge,escape,icon,identityNotice,prefs,volumeIcon,$,type Icon} from './ui.ts'
import {resultLinks} from './share-ui.ts'
import {fullscreenButton} from './display.ts'
import './platform.css'
export {outboundPlan,turnbackDoor} from './platform.ts'

const tool=(act:string,label:string,symbol:Icon)=>
  `<button class="ib" data-act="${act}" title="${label}" aria-label="${label}">${icon(symbol,18)}</button>`
const seconds=(t:number)=>Math.max(0,Math.ceil(t))+tr(' 秒',' s')
const trainLabel=(lane:PlatformLane)=>{
  const speed=Math.round(lane.speed*3.6)+' km/h'
  const eta=seconds(-lane.seconds)
  switch(lane.phase){
    case 'waiting':return lane.through?tr('通過まで ','Pass in ')+eta:tr('到着まで ','Arrives in ')+eta
    case 'approach':return lane.through?tr('通過列車 接近','Nonstop train approaching'):tr('まもなく到着','Arriving')+' · '+eta
    case 'passing':return tr('通過中','Passing')+' · '+speed
    case 'arrived':return tr('停車中','Stopped')
    case 'opening':return tr('開扉中','Opening doors')
    case 'open':return tr('乗車可','Board now')+' · '+seconds(lane.dwell)
    case 'closing':return tr('ドアが閉まります','Doors closing')
    case 'closed':return tr('発車します','Departing')
    case 'leaving':return tr('次の列車まで ','Next in ')+seconds(lane.nextIn)
  }
}
const generated=()=>tr('ゲーム内ダイヤ','Simulated service')

/** The platform lives only while visiting the station. Its timetable does
 * not follow the network map's live observations or the previous cab. */
export class PlatformMode {
  view:PlatformView
  choices:Journey[]=[]
  private net:Network
  private reverse?:TrackStop
  private clock:number
  private key=''
  private board=''
  constructor(net:Network,c:Course,st:Platform,plan:Journey,reverse?:TrackStop,alighting?:Boarding,clock=Date.now(),timings?:PlatformTimings){
    this.view=new PlatformView(c,st,plan,alighting,timings)
    this.view.otherNumber=reverse?.platform
    this.net=net;this.reverse=reverse;this.clock=clock
  }
  get time(){return this.clock+this.view.timetable.elapsed*1000}
  get current(){return this.view.timetable.current}
  get plan(){return this.current.plan}
  get walker(){return this.view.walker}
  get traffic(){return this.view.timetable}
  mount(){
    const {course:c,st}=this.view
    const game=$('#game')
    game.dataset.mode='platform';game.dataset.walk='true';game.dataset.sheet=''
    game.classList.remove('overspeed')
    $('#platform')?.remove()
    const name=escape(stationName(st.stop))
    $('#heads-up').insertAdjacentHTML('beforeend',`<div id="platform">
      <div class="platform-top">
        <button class="glass platform-station" data-act="line" title="${tr('乗換・方面変更（L）','Transfers and directions (L)')}">
          ${badge(c.line,st.stop.code,'num')}
          <span><b>${name}</b><small id="platform-line"></small></span>${icon('ChevronDown',15)}
        </button>
        <div class="glass platform-tools">
          <time id="platform-clock"></time>
          <button class="ib" data-act="speed" id="platform-rate" title="${tr('時間倍率（T）','Speed (T)')}">1×</button>
          ${tool('pause',tr('一時停止（P）','Pause (P)'),'Pause')}
          ${action('sound','Volume2',tr('サウンド（M）','Toggle sound (M)'),18,'sound')}
          ${tool('hide',tr('表示を隠す（H）','Hide HUD (H)'),'EyeOff')}
          ${tool('chart',tr('路線マップ（G）','Map (G)'),'MapIcon')}
        </div>
        <div class="platform-caption"><span>${generated()}</span> · ${identityNotice()}</div>
        <div class="platform-look glass">${tool('look',tr('列車の方を向く（R）','Face the train (R)'),'Scan')}
          ${tool('next',tr('次の列車へ（N）','Skip to next train (N)'),'FastForward')}
          ${this.traffic.island?tool('cross',tr('反対側へ（X）','Cross the island (X)'),'ArrowUpDown'):''}
        </div>
      </div>
      <div class="platform-hints"><span>W A S D</span> ${tr('歩く','Walk')}　${tr('ドラッグで見回す','Drag to look around')}</div>
      <div class="platform-board glass">
        <div id="platform-status"><i></i><strong id="platform-phase"></strong><button data-act="sit" hidden>${icon('Armchair',15)}<span></span></button></div>
        <div class="platform-run"><b id="platform-type"></b><span id="platform-dest"></span></div>
        <div class="platform-next" id="platform-next"></div>
        <div class="platform-actions">
          <button data-act="board" class="amber" title="${tr('乗車する（E）','Board (E)')}">${icon('Armchair',16)}${tr('乗る','Ride')}</button>
          <button data-act="takeover" title="${tr('運転する（C）','Drive (C)')}">${icon('Gauge',16)}${tr('運転','Drive')}</button>
          <button data-act="skip" title="${tr('待ち時間を進める（N）','Skip the wait (N)')}">${icon('FastForward',16)}<span></span></button>
          <button data-act="line" title="${tr('乗換・方面変更（L）','Transfers and directions (L)')}">${icon('Route',16)}<span></span></button>
        </div>
      </div>
    </div>`)
    const sound=$('.platform-tools .sound')
    sound.innerHTML=volumeIcon(prefs.muted||!prefs.volume)
    sound.setAttribute('aria-pressed',String(!prefs.muted&&!!prefs.volume))
    this.key=this.board=''
  }
  update(rate:number){
    const lane=this.current,far=this.traffic.selected===-1
    const phase=lane.phase,can=lane.boardable,near=this.walker.nearby?.kind
    const seat=!!this.walker.seat
    const stamp=jst(this.time)
    const status=trainLabel(lane)
    const key=[rate,stamp,status,phase,far,lane.serial,near,seat,lane.skipSeconds>0].join('/')
    if(this.key===key)return
    this.key=key
    const root=$('#platform')
    const put=(selector:string,text:string)=>{
      const target=$(selector,root)
      if(target.textContent!==text)target.textContent=text
    }
    const plate=(far?this.reverse:this.view.st)?.platform
    put('#platform-line',lineName(lane.line.code)+(plate?tr('　'+plate+'番線',' · Track '+plate):''))
    root.dataset.phase=phase;root.dataset.track=far?'opposite':'near'
    root.dataset.through=String(lane.through&&phase!=='leaving')
    root.dataset.dir=String(lane.dir)
    root.dataset.service=lane.current.service.id
    put('#platform-clock',stamp);put('#platform-rate',rate+'×')
    put('#platform-phase',status)
    const next=lane.next
    const name=stationName(lane.destination)
    put('#platform-type',serviceType(lane.current.service.type))
    put('#platform-dest',tr(name+' 行','to '+name))
    const line=lane.line
    const nextName=stationName(line.stops[next.service.stopIndices.at(-1)!])
    const info=tr('次発 ','Next · ')+serviceType(next.service.type)+' '+tr(nextName+' 行','to '+nextName)
      +(next.pass?tr('（通過）',' · Pass'):'')
    put('#platform-next',lane.through&&phase!=='leaving'?
      tr('ホームドアから離れてください','Stand clear of the platform edge'):info)
    const change=[can,seat,near,lane.skipSeconds>0,phase].join('/')
    if(change===this.board)return
    this.board=change
    for(const act of ['board','takeover'])$('[data-act='+act+']',root).hidden=!can
    const jump=$<HTMLButtonElement>('[data-act=skip]',root)
    $('[data-act=next]',root).hidden=!can
    jump.hidden=can
    jump.disabled=lane.skipSeconds<=0
    put('[data-act=skip] span',phase==='approach'&&!lane.through?tr('停車まで進む','Skip to stop'):
      phase==='waiting'?tr('接近まで進む','Skip wait'):tr('次の列車へ','Next train'))
    $('[data-act=sit]',root).hidden=!seat&&near!=='bench'
    put('[data-act=sit] span',seat?tr('立つ','Stand'):tr('座る','Sit'))
    put('.platform-actions [data-act=line] span',tr('乗換','Transfer'))
    root.dataset.stairs=String(near==='stairs'||near==='map')
  }
  transferMenu(){
    const {line,start,dir}=this.plan
    this.choices=interchanges(this.net,line,start,dir)
    const layer=$('#route-layer')
    layer.hidden=false
    const other=(j:Journey)=>j.line===line&&j.start===start
    const heading=tr('乗換・方面変更','Transfers & directions')
    layer.innerHTML=`<article class="glass platform-routes" role="dialog" aria-label="${heading}">
      <header>${badge(line,line.stops[start].code,'num')}<div><b>${heading}</b><small>${escape(stationName(line.stops[start]))}</small></div>
      ${tool('route-close',tr('閉じる','Close'),'X')}</header>
      <div class="platform-choices">${this.choices.map((j,i)=>{
        const station=stationName(j.line.stops[j.start])
        const via=stationName(j.line.stops[j.start+j.dir]),end=place(destName(j))
        const name=other(j)?this.traffic.island?tr('反対側の番線','Across the island'):tr('階段で反対方面へ','Stairs to opposite side'):lineName(j.line.code)
        const title=tr(end+'方面','Toward '+end)
        return `<button data-act="transfer" data-choice="${i}" data-connection="${j.line.code}-${j.start}-${j.dir}">
          ${badge(j.line,j.line.stops[j.start].code,'num')}<span><small>${escape(name)} · ${escape(station)}</small>
          <b>${escape(title)}</b> <small>${tr('次は ','Next · ')}${escape(via)}</small></span>${icon('ChevronRight',16)}</button>`
      }).join('')||`<p>${tr('この駅に乗換先はありません。','No other platforms here.')}</p>`}</div>
      <button class="btn light" data-act="route-close">${tr('ホームへ戻る','Back to platform')}</button>
    </article>`
  }
  pause(){
    const layer=$('#pause-layer')
    layer.hidden=false
    const {line,start}=this.plan
    layer.innerHTML=`<article class="glass menu-board platform-pause"><section>
      <div class="pause-title">${badge(line,line.stops[start].code,'num')}<div><h2>${escape(stationName(line.stops[start]))}</h2>
      <small>${lineName(line.code)} · ${generated()}</small></div></div>
      <div class="platform-instructions">${tr('ドラッグで見回し、移動パッドや WASD で歩きます。乗車は開いた扉へ進むか E、運転は C。','Drag to look. Walk with the pad or WASD. Walk through open doors or press E to board. C to drive.')}</div>
      ${resultLinks()}</section><section>
      <button class="btn amber" data-act="resume">${icon('Play',18)}${tr('ホームへ戻る','Resume')}</button>
      <button class="btn light" data-act="line">${icon('Route',18)}${tr('乗換・方面変更','Transfers & directions')}</button>
      <button class="btn light" data-act="exit">${icon('MapIcon',17)}${tr('路線マップに戻る','Back to network map')}</button>
      <div class="menu-tools"><button data-do="records">${icon('Trophy',17)}${tr('走行記録','My trips')}</button>
        ${tool('help',tr('操作方法','Help'),'CircleHelp')}${tool('settings',tr('設定','Settings'),'Settings')}
        ${tool('sound',tr('音声切替','Sound'),prefs.muted?'VolumeOff':'Volume2')}${fullscreenButton(true)}</div>
      <div class="identity-notice menu-identity">${identityNotice()}</div>
    </section></article>`
  }
}
