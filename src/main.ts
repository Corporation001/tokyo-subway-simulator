import '@fontsource-variable/inter'
import '@fontsource-variable/noto-sans-jp'
import '@fontsource/barlow-condensed/600.css'
import './style.css'
import './language.css'
import './share.css'
import './records.css'
import './safe-area.css'
import {lines,loadNetwork,mainCode,home,jst,optionsAt,terminal,routeName,destName,destIndex,progressAt,type Feed,type Journey,type Vehicle,type Dir,type Line} from './lines.ts'
import {RailMap,type Pick} from './map.ts'
import {icon,$,all,action,badge,jstatus,prefs,savePrefs,toast,escape,basis,rowText,volumeIcon,clockText,operatorLabel,type Preferences} from './ui.ts'
import {displayCode,displayLine} from './identity.ts'
import {search,stationDialog,modal,lineList,trainDialog,settings,serviceDialog,directions,stoppingPattern,help,credits} from './dialogs.ts'
import {serviceName,stationRun} from './services.ts'
import {shell,renderChrome} from './shell.ts'
import {tr,isEnglish,applyDocumentLanguage,setLanguage,stationName,lineName,operatorName,place,modelName,serviceType,type Language} from './i18n.ts'
import type {StartMode} from './trip-links.ts'
import type {StartOptions} from './platform.ts'
import type {WebGLRenderer} from 'three'
import type {Game} from './game.ts'
import {loadTracks,nextFrame,preparation} from './preparation.ts'
import {startTripAudio,endTripAudio} from './audio-session.ts'
import {readTrip,reflectTrip} from './trip-links.ts'
import {tripShare} from './share.ts'
import {linkOptions,mapLinks,sendTrip} from './share-ui.ts'
import {RecordBook} from './records.ts'
import {openRecords} from './record-panel.ts'
import {followDisplay,toggleFullscreen} from './display.ts'

const app=$('#app')
async function requestFeed(request?:Promise<Response|null>):Promise<Feed|undefined>{
  try{
    const res=await (request??fetch('/api/live',{cache:'no-store',signal:AbortSignal.timeout?.(11500)}))
    if(!res?.ok)return
    const data:Feed=await res.json()
    if(data.lines&&Array.isArray(data.trains)&&Array.isArray(data.estimates))return data
  }catch{/* An offline map can still start a trip. */}
}
async function init(){
  applyDocumentLanguage()
  const boot=document.querySelector<HTMLScriptElement&{rail?:Promise<Response|null>;live?:Promise<Response|null>}>('#map-requests')
  const initialFeed=requestFeed(boot?.live)
  const network=loadNetwork(boot?.rail)
  boot?.remove()
  const net=await network
  app.innerHTML=shell
  renderChrome()
  const initial=readTrip(net,location.search)
  const records=new RecordBook(net)
  let journey=initial.plan
  let pendingSelection=false
  let active:Game|undefined
  let pending:{controller:AbortController;audio?:AudioContext;renderer?:WebGLRenderer}|undefined
  let feed:Feed|undefined
  let vehicles:Vehicle[]=[]
  let refreshTimer=0,loading=false,request=0,lastRequest=0
  const dlg=$<HTMLDialogElement>('#modal')
  const map=new RailMap($('#geography'),net,journey)
  new ResizeObserver(()=>{
    const list=$('.line-buttons')
    if(!list||list.scrollWidth<=list.clientWidth)return
    const current=$('[aria-pressed=true]',list)
    const x=current.offsetLeft-list.offsetLeft
    if(x<list.scrollLeft||x+current.offsetWidth>list.scrollLeft+list.clientWidth){
      list.scrollLeft=x-(list.clientWidth-current.offsetWidth)/2
    }
  }).observe($('#railbar'))
  const close=()=>{if(dlg.open)dlg.close();$('#layers').hidden=true}
  const status=()=>serviceDialog(net,feed,loading)
  function tools(){
    all('.sound').forEach(el=>{
      el.innerHTML=volumeIcon(prefs.muted||!prefs.volume)
      el.setAttribute('aria-pressed',String(!prefs.muted&&!!prefs.volume))
      el.title=prefs.muted?tr('音をオン（M）','Unmute (M)'):tr('音をオフ（M）','Mute (M)')
      el.setAttribute('aria-label',el.title)
    })
  }
  function changeLanguage(code:Language){
    setLanguage(code)
    close()
    $('#toast').hidden=true
    renderChrome(!!active?.onMap)
    renderCard()
    layers()
    map.refreshLanguage()
    active?.refreshLanguage()
    clock();sync();tools()
    const control=$('[data-lang="'+code+'"]')
    control.focus({preventScroll:true})
    document.fonts.ready.then(()=>map.invalidate())
  }
  function clock(){
    const now=jst(Date.now())
    $('#jst').innerHTML=clockText(now)
  }
  function sync(){
    const live=feed?.trains.length??0
    const online=$('#online')
    const freshData=!!feed&&Date.now()-feed.now<90000
    const connected=freshData&&Object.values(feed!.feeds).some(x=>x.state==='ok')
    const hasPositions=feed?.feeds.toeiTrains?.state==='ok'
    online.className=connected?'live':''
    $('span',online).textContent=connected?hasPositions?'LIVE':tr('運行情報','Status'):tr('オフライン','Offline')
    online.setAttribute('aria-label',tr('運行状況','Service status')+' · '+$('span',online).textContent)
    online.title=connected?tr(
      `${displayLine('A').operator}の実位置 ${live}本 ・ 推定 ${feed!.estimates.length}本　最終照会 ${jst(feed!.now)}`,
      `${displayLine('A').operatorEn} · ${live} tracked · ${feed!.estimates.length} estimated · Updated ${jst(feed!.now)} JST`
    ):tr('リアルタイム情報なし','Live data unavailable')
    $('#live-count').textContent=vehicles.length?String(vehicles.length):''
    $('#number-live').textContent=live+tr(' 本','')
    $('#number-model').textContent=(feed?.estimates.length??0)+tr(' 本','')
    $('#service-alert').hidden=!feed||!Object.values(feed.lines).some(s=>s.status==='disrupted')
    if($('#line-status'))$('#line-status').innerHTML=jstatus(feed?.lines[journey.line.code])
    if(dlg.open&&dlg.dataset.kind==='status'){
      const y=$('#dialog-content').scrollTop
      status();$('#dialog-content').scrollTop=y
    }
    if(dlg.open&&dlg.dataset.kind==='trains'){
      const filter=$<HTMLSelectElement>('#train-filter')
      const focused=document.activeElement
      if(focused!==filter){
        const id=(focused as HTMLElement|null)?.dataset.vehicle
        const y=$('#dialog-content').scrollTop
        trainDialog(net,journey,vehicles,filter.value)
        $('#dialog-content').scrollTop=y
        if(id)all('[data-vehicle]').find(b=>b.dataset.vehicle===id)?.focus({preventScroll:true})
      }
    }
  }
  async function poll(initial?:Promise<Feed|undefined>){
    if(loading)return
    loading=true;lastRequest=Date.now();clearTimeout(refreshTimer)
    try{
      const data=await (initial??requestFeed())
      if(!data)throw Error('No live service')
      feed=data
      vehicles=[...feed.trains,...feed.estimates]
      if(journey.train){
        const updated=vehicles.find(t=>t.id===journey.train?.id)
        if(updated&&updated.from!==updated.destinationIndex)select({line:journey.line,start:updated.from,dir:updated.dir,train:updated},'none',false)
        else if(!active){
          const line=journey.line,start=updated?.from??journey.start
          select({line,start,dir:start===line.stops.length-1?-1:start===0?1:journey.dir},'none',false)
          toast(tr('選択列車の追跡が終了したため、駅からの出発に切り替えました','Train tracking ended. You can start a new trip from this station.'))
        }
      }
    }catch{
      if(!feed||Date.now()-feed.now>65000){
        feed=undefined;vehicles=[]
        if(journey.train)select({line:journey.line,start:journey.start,dir:journey.dir},'none',false)
      }
    }finally{
      sync();loading=false
      map.setFeed(vehicles,feed?.now??0)
      refreshTimer=window.setTimeout(poll,document.hidden?45000:15000)
    }
  }

  function renderCard(){
    const scroller=$('.line-buttons')
    const old=Number(scroller?.scrollLeft||0)
    const previous=scroller?.querySelector<HTMLElement>('[aria-pressed=true]')?.dataset.line
    const {line,start,train}=journey
    const code=mainCode(line.code),end=destIndex(journey)
    const label=displayLine(line.code)
    const origin=line.stops[start],destination=line.stops[end]
    const model=modelName(line)
    const track=train?rowText(train,line):stationName(origin)
    const rawDest=train?.destination||destName(journey)
    const short=place(rawDest)
    const through=rawDest!==destination.name
    document.documentElement.style.setProperty('--route',line.color)
    const img='/art/photo/'+line.code+'.webp'
    const title=lineName(line.code)
    const type=escape(serviceType(serviceName(journey)))
    const vehicleText=train?`<button data-do="trains" class="journey-source" title="${escape(train.number)} · ${type}">${icon('Radio',15)}<b>${escape(train.number)} · ${type}</b> <span>${basis(train)}${train.basis==='live'?'　'+jst(train.updatedAt):''}</span>${icon('ChevronRight',14)}</button>`:
      `<button data-do="pattern" class="journey-source run-choice ${journey.service?'fast':''}">${icon('Route',16)}<b>${type}</b>
        <span>${tr('種別・停車駅','Service & stops')}</span>${icon('ChevronDown',15)}</button>`
    $('#card').innerHTML=`<div class="card-heading">
        <button data-do="lines" id="choose-line">${badge(line,line.code)}
          <span class="line-name"><span class="operator-name">${operatorLabel(line.code)}</span><strong>${title}</strong><small lang="${tr('en','ja')}">${tr(label.en,label.name)}</small></span>${icon('ChevronDown',16)}</button>
        <button data-do="status" id="line-status">${jstatus(feed?.lines[line.code])}</button>
        ${action('collapse','X',tr('車両パネルを閉じる','Collapse train panel'),17,'hide-card')}
      </div>
      <div class="art">
        <img class="train-photo" src="${img}" alt="${operatorName(line.code)} ${model}${tr(' 車両イメージ',' train')}" fetchpriority="high">
        <div class="art-label"><strong>${model}</strong><span>${line.train.count}${tr('両編成',' cars')}</span></div>
        <button class="switch-model" data-do="trains" title="${tr('運行中の列車を選択','Pick a train on this line')}">${icon('TrainFront',15)}${tr('列車選択','Pick train')}${icon('ChevronRight',13)}</button>
      </div>
      <div class="choices">
        <div class="journey-options">${vehicleText}
          <button data-do="platform" title="${escape(stationName(origin))} · ${tr('ホームで待つ','Wait on the platform')}">
            ${icon('PersonStanding',16)}${tr('ホームで待つ','Wait on platform')}</button>
        </div>
        <div class="journey">
          <div class="dots"><i></i><i></i></div>
          <button data-do="stations" class="choose" aria-label="${tr('出発駅','From')} ${stationName(origin)}" title="${escape(track)}">
            <span>${train?tr('現在地','At'):tr('出発駅','From')}</span>
            <strong class="${track.length>(isEnglish()?13:7)?'long':''}">${escape(track)}</strong>
            ${train?'':'<small>'+displayCode(origin.code)+'</small>'}${icon('ChevronDown',15)}
          </button>
          <button data-do="directions" class="choose" aria-label="${tr('行き先','To')} ${escape(short)}" title="${escape(short)}">
            <span>${tr('行き先','To')}</span><strong class="${short.length>(isEnglish()?13:6)?'long':''}">${escape(short)}${tr('<em> 行</em>','')}</strong>
            ${!through?'<small>'+displayCode(destination.code)+'</small>':''}${icon('ChevronDown',15)}
          </button>
          ${action('reverse','ArrowUpDown',tr('反対方面に切り替え','Reverse direction'),17)}
        </div>
        ${train&&through?'<span class="boundary">'+tr('シミュレーションは '+destination.name+' まで','Playable as far as '+stationName(destination))+'</span>':''}
        <div class="actions">
          <button class="btn light" data-do="ride">${icon('Armchair',19)}${tr('乗車する','Ride')}</button>
          <button class="btn amber" data-do="drive">${icon('Gauge',20,2.1)}${tr('運転する','Drive')}</button>
          ${mapLinks()}
        </div>
      </div>`
    $('#selected-marker button').innerHTML=`<span class="mark-label">${train?icon('TrainFront',16):'<span>'+displayCode(origin.code)+'</span>'}<b>${train?escape(train.number):stationName(origin)}</b></span>`
    $('#selected-marker button').dataset.do=train?'trains':'stations'
    $('#railbar').innerHTML=`<button class="line-menu" data-do="lines">${icon('List',17)}<span>${tr('路線','Lines')}</span></button><div class="line-buttons">${lines.map(k=>
      `<button data-line="${k}" title="${routeName(net[k])}" aria-label="${routeName(net[k])}" aria-pressed="${code===k}" class="${k==='A'?'toei':''}" style="--line:${net[k].color}">${badge(net[k],k)}</button>`).join('')}</div>`
    $('#expand').innerHTML=badge(line)+title+icon('ChevronRight',16)
    const list=$('.line-buttons')
    if(list.scrollWidth>list.clientWidth){
      if(code===previous)list.scrollLeft=old
      else{
        const current=$('[aria-pressed=true]',list)
        list.scrollLeft=current.offsetLeft-list.offsetLeft-list.clientWidth/2+current.offsetWidth/2
      }
    }
  }
  function select(plan:Journey,fly:'none'|'center'|'fit'|'reveal'='none',reopen=true){
    if(reopen)close()
    journey=plan
    pendingSelection=false
    if(reopen){
      $('#card').hidden=false;$('#expand').hidden=true
      $('#geography').classList.remove('reduced')
    }
    renderCard();map.setJourney(plan,fly)
    if(!$('#hub').hidden)reflectTrip(plan)
  }
  function chooseStation(line:Line,start:number,fly:'none'|'center'|'reveal'='reveal'){
    const dir=start===line.stops.length-1?-1:start===0?1:journey.line===line?journey.dir:1
    fromStation(line,start,dir,fly)
  }
  function fromStation(line:Line,start:number,dir:Dir,fly:'none'|'center'|'reveal'){
    const wanted=line===journey.line?journey.service?.id:undefined
    const next=stationRun(line,start,dir,wanted)
    select(next,fly)
    if(wanted&&!next.service)toast(tr('この駅・方面では各駅停車に切り替えました。','Switched to local for this station and direction.'))
  }
  function chooseTrain(t:Vehicle){
    const line=net[t.line]
    if((t.destinationIndex-t.from)*t.dir<=0){
      chooseStation(line,t.from,'center')
      toast(tr('この列車は終着です。この駅から新しく出発できます。','This train has reached its last stop. Start a new trip from here.'));return
    }
    select({line,start:t.from,dir:t.dir,train:t},'center')
  }
  function clickStation(p:Pick){
    const name=p.line.stops[p.index].name
    const choices=optionsAt(net,name)
    if(choices.length===1||map.solo){chooseStation(p.line,p.index);return}
    modal(tr(name+'駅',place(name)+' Station'),`<h3>${tr('乗車する路線','Choose a line')}</h3>${choices.map(({line,index,st})=>
      `<button class="list-row" data-stop="${line.code},${index}">${badge(line,st.code,'num')}
      <span class="value"><strong>${routeName(line)}</strong><small>${line.code==='E'&&name==='都庁前'?index===0?tr('新宿西口方面','Toward Shinjuku-nishiguchi'):tr('新宿・光が丘方面','Toward Shinjuku and Hikarigaoka'):tr(displayLine(line.code).en,displayLine(line.code).operatorEn)}</small></span>${icon('ChevronRight',17)}</button>`).join('')}`,'transfer')
  }
  map.onPick=p=>p.train?chooseTrain(p.train):clickStation(p)
  map.onStation=clickStation
  map.onBlank=()=>{$('#layers').hidden=true}
  function layers(){
    const layer=$('#layers')
    layer.innerHTML=`<h3>${tr('地図の表示','Map layers')}</h3>${([['solo',tr('選択路線のみ','Selected line only'),map.solo],['city',tr('市街地','City map'),map.cityVisible],['labels',tr('駅名','Station names'),map.labels]] as const).map(([k,name,state])=>
     `<button class="check" data-toggle="${k}" role="switch" aria-checked="${state}"><span>${name}</span><i></i></button>`).join('')}
     <h3>${tr('列車の表示','Trains')}</h3><div class="pills">${[['all',tr('すべて','All')],['live',tr('実データ','Live')],['off',tr('なし','Off')]].map(([k,l])=>`<button data-show="${k}" aria-pressed="${map.trains===k}">${l}</button>`).join('')}</div>
     <button data-do="line-fit" class="link-row">${icon('Route',16)}${tr('路線全体を表示','Show whole line')}</button>`
    $('#map-key').hidden=map.trains==='off'
    $('#map-key span:last-child').hidden=map.trains==='live'
  }
  function sound(){
    prefs.muted=!prefs.muted
    if(!prefs.muted&&!prefs.volume)prefs.volume=.5
    savePrefs();tools();active?.applySettings()
    if(!active)toast(prefs.muted?tr('走行音をオフにしました','Sound off'):tr('乗車・運転時の走行音をオンにしました','Train sounds on'),1700)
  }
  let lightRequest=0,loadingSky:Game|undefined
  function skyStatus(error=''){
    const note=$('#light-state')
    if(!dlg.open||!note){if(error)toast(error);return}
    const group=$('[data-pref=light]').parentElement!
    if(loadingSky){
      group.setAttribute('aria-busy','true')
      note.textContent=tr('読み込み中…','Loading…')
    }else{
      group.removeAttribute('aria-busy')
      note.textContent=error
    }
  }
  function openSettings(){settings();tools();skyStatus()}
  async function preference(k:keyof Preferences,v:string){
    let light
    if(k==='light'){
      const id=++lightRequest,game=active
      let error=''
      // Keep the complete previous lighting until the chosen sky is ready.
      // A slower response must never override a later choice.
      loadingSky=game;skyStatus()
      try{
        if(game)light=await game.prepareLight(v as Preferences['light'])
        if(id!==lightRequest||active!==game)return
      }catch{
        error=tr('読み込み失敗。もう一度お試しください。','Sky unavailable. Please try again.')
        return
      }finally{
        if(id===lightRequest&&active===game){loadingSky=undefined;skyStatus(error)}
      }
    }
    Object.assign(prefs,{[k]:v==='true'?true:v==='false'?false:v})
    all('[data-pref="'+k+'"]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.val===v)))
    savePrefs();tools();active?.applySettings(light)
  }
  function back(){
    request++;loadingSky=undefined;$('#loading').hidden=true
    if(pending){
      pending.controller.abort()
      pending.renderer?.dispose();pending.renderer?.forceContextLoss()
      endTripAudio(pending.audio)
      pending=undefined
    }
    active?.dispose();active=undefined
    $('#game').inert=false
    $('#game').hidden=true;$('#hub').hidden=false
    map.player=undefined;$('#continue').hidden=true
    if(pendingSelection)select(journey,'none',false)
    map.setVisible(true);close();tools()
    reflectTrip(journey)
  }
  function chart(line:Line,d:number,dir:Dir){
    $('#game').hidden=true;$('#hub').hidden=false;$('#continue').hidden=false
    if(pendingSelection)select(journey,'none',false)
    map.player={line,d,dir};map.setVisible(true)
    reflectTrip(journey)
    tools()
  }
  function continueGame(){
    if(!active?.onMap||!map.player)return
    close()
    // A closed dialog restores focus to its opener. Do not let a rapid
    // Space after G activate a map button while the cab is visible.
    const opener=document.activeElement
    if(opener instanceof HTMLElement&&$('#hub').contains(opener))opener.blur()
    $('#continue').hidden=true;map.player=undefined
    map.setVisible(false);$('#game').hidden=false;$('#hub').hidden=true
    active.fromMap()
  }
  async function play(mode:StartMode,plan=journey,direct=false,options?:StartOptions){
    if(!$('#loading').hidden)return
    close()
    if(mode==='platform'&&plan.train)plan=stationRun(plan.line,plan.start,plan.dir)
    if(plan!==journey)select(plan,'none',false)
    if(plan===journey&&plan.train&&feed){
      plan={...plan,train:{...plan.train,progress:progressAt(plan.train,(Date.now()-feed.now)/1000)}}
    }
    const token=++request
    loadingSky=undefined
    $('#continue').hidden=true;map.player=undefined
    const cover=$('#loading'),gameRoot=$('#game')
    const message=$('#loading-message'),percent=$('#loading-percent'),meter=$('#load-meter')
    const report=preparation((value,ja,en)=>{
      if(token!==request)return
      const label=tr(ja,en)
      if(message.textContent!==label)message.textContent=label
      percent.textContent=value+'%'
      meter.setAttribute('aria-valuenow',String(value))
      meter.style.setProperty('--fraction',String(value/100))
    })
    $('#preparing').textContent=lineName(plan.line.code)+tr('　',' · ')+
      (mode==='platform'?stationName(plan.line.stops[plan.start]):modelName(plan.line))
    cover.hidden=false;gameRoot.inert=true
    map.setVisible(false);$('#hub').hidden=true
    const previous=active?.audioContext
    const renderer=active?.dispose(true);active=undefined
    const audio=startTripAudio(previous,prefs.muted?0:prefs.volume,{deferPlayback:direct})
    reflectTrip(plan,mode)
    const controller=new AbortController()
    pending={controller,audio,renderer}
    try{
      // Keep the first 0% frame even on a warm restart.
      const firstPaint=nextFrame().then(nextFrame)
      const [{Game},tracks]=await Promise.all([
        import('./game.ts').then(async module=>{await firstPaint;report('engine');return module}),
        loadTracks(controller.signal).then(async data=>{await firstPaint;report('tracks');return data})
      ])
      await nextFrame()
      if(token!==request)return
      const game=new Game(net,plan,mode,audio,{
        back,chart,restart:(m,p,o)=>void play(m,p,false,o),
        // The map is suspended. Defer its layout and photo until it is shown.
        select:p=>{journey=p;pendingSelection=true},
        settings:openSettings,help,records,
        report,
        full:toggleFullscreen,sound,vehicles:()=>({vehicles,now:feed?.now??0})
      })
      active=game;pending=undefined
      gameRoot.hidden=false
      await game.open(tracks,options,renderer)
      if(token!==request)return
      tools()
      report('ready')
      // Only the completed state is held, briefly, so even a high-refresh
      // display can present the full bar. No work is deferred past 100%.
      const completed=performance.now()
      do{await nextFrame()}while(token===request&&performance.now()-completed<50)
      if(token!==request)return
      gameRoot.inert=false;cover.hidden=true
      game.begin()
    }catch(e){
      if(token!==request)return
      back()
      const graphics=e instanceof Error&&/webgl|graphics context/i.test(e.message)
      const message=graphics?tr(
        'このブラウザで WebGL 2 を開始できません。別のタブを閉じ、端末の標準ブラウザで開き直してください。地図と運行情報はそのまま利用できます。',
        'WebGL 2 couldn’t start. Close unused tabs or open the game in your regular browser. The map and service status are still available.'):
        tr('車両や線路の読み込みに失敗しました。接続を確認してもう一度お試しください。','Some train or track assets failed to load. Check your connection and try again.')
      modal(tr('乗車を開始できません','Unable to start the trip'),`<p class="note">${message}</p>
        <button class="btn amber" id="retry-trip">${tr('もう一度試す','Try again')}</button>
        <button class="link-row" data-do="dismiss">${tr('路線マップへ戻る','Back to the map')}</button>`,'retry')
      $('#retry-trip').onclick=()=>void play(mode,plan,false,options)
    }
  }
  function execute(k:string){
    const {line,start,dir}=journey
    switch(k){
      case 'dismiss':close();break
      case 'continue':continueGame();break
      case 'map-home':map.home();break
      case 'collapse':$('#card').hidden=true;$('#expand').hidden=false;$('#geography').classList.add('reduced');map.invalidate();break
      case 'expand':$('#card').hidden=false;$('#expand').hidden=true;$('#geography').classList.remove('reduced');map.invalidate();break
      case 'search':search(net,journey);break
      case 'lines':modal(tr('路線を選択','Choose a line'),lineList(net,branchesSorted(),line.code,false,records.read()),'lines');break
      case 'records':openRecords(net,records,plan=>{
        active?.toMap()
        select(plan,'fit')
      },()=>active?.clearRecordNotice());break
      case 'stations':stationDialog(net,journey);break
      case 'directions':directions(journey);break
      case 'pattern':stoppingPattern(net,journey,plan=>select(plan,plan.service||plan.line!==line||plan.start!==start?'fit':'none'));break
      case 'reverse':{
        const flip=dir===1?-1:1
        const atEnd=terminal(line,flip)===start
        fromStation(line,atEnd?destIndex(journey):start,flip,'reveal');break
      }
      case 'trains':trainDialog(net,journey,vehicles);break
      case 'status':status();break
      case 'refresh':void poll();break
      case 'layers':layers();$('#layers').hidden=!$('#layers').hidden;break
      case 'locate':map.locate();break
      case 'fit':map.fit();break
      case 'line-fit':map.fit(line);close();break
      case 'in':map.zoom(1.5);break
      case 'out':map.zoom(1/1.5);break
      case 'settings':openSettings();break
      case 'help':help();break
      case 'credits':credits();break
      case 'sound':sound();break
      case 'full':void toggleFullscreen();break
      case 'ride':case 'drive':case 'platform':void play(k);break
      case 'copy-link':case 'share-link':void sendTrip(tripShare(location.href,journey,'map'),k==='share-link',true);break
      case 'link-options':linkOptions(journey);break
      case 'cancel-load':back();break
    }
  }
  function branchesSorted(){const a=[...lines];a.splice(2,0,'Mb');return a}
  app.addEventListener('click',ev=>{
    const el=ev.target as HTMLElement
    if(el===dlg){const b=dlg.getBoundingClientRect();if(ev.clientX<b.left||ev.clientX>b.right||ev.clientY<b.top||ev.clientY>b.bottom)close();return}
    if(!el.closest('#map-flags'))$('#layers').hidden=true
    const button=el.closest<HTMLButtonElement>('button')
    if(!button||button.disabled)return
    const a=button.dataset
    if(a.lang==='en'||a.lang==='ja')changeLanguage(a.lang)
    else if(a.do)execute(a.do)
    else if(a.line)select(home(net[a.line]),'fit')
    else if(a.branch)stationDialog(net,home(net[a.branch]))
    else if(a.stop){
      const [code,index]=a.stop.split(',')
      chooseStation(net[code],Number(index),'center')
    }else if(a.service){const plan=home(net[a.service]);select(plan,'fit');trainDialog(net,plan,vehicles)}
    else if(a.vehicle){
      const t=vehicles.find(v=>v.id===a.vehicle)
      if(t)chooseTrain(t)
      else{trainDialog(net,journey,vehicles);toast(tr('列車一覧を更新しました','Train list updated'))}
    }else if(a.dir){
      fromStation(journey.line,journey.start,Number(a.dir) as Dir,'reveal')
    }else if(a.pref&&a.val)preference(a.pref as keyof Preferences,a.val)
    else if(a.toggle||a.show){
      if(a.toggle==='solo')map.solo=!map.solo
      if(a.toggle==='labels')map.labels=!map.labels
      if(a.toggle==='city')map.cityVisible=!map.cityVisible
      if(a.show)map.trains=a.show as typeof map.trains
      layers();map.invalidate()
    }
  })
  app.addEventListener('input',ev=>{
    const el=ev.target as HTMLInputElement
    if(el.dataset.range==='volume'){
      prefs.volume=Number(el.value)*.01;prefs.muted=prefs.volume===0
      $('#vol-val').textContent=el.value+'%';tools();savePrefs();active?.applySettings()
    }
  })
  window.addEventListener('keydown',ev=>{
    if(ev.metaKey||ev.ctrlKey||ev.altKey||dlg.open||(ev.target as HTMLElement).matches('input,select'))return
    if(!$('#loading').hidden){if(ev.key==='Escape')back();return}
    if(ev.code==='KeyM')sound()
    else if(ev.code==='KeyF'&&!ev.repeat)void toggleFullscreen()
    else if(active?.onMap&&(ev.key==='Escape'||ev.code==='KeyG'))continueGame()
    else if(active&&!active.onMap)active.key(ev)
    else if(ev.key==='/'){ev.preventDefault();search(net,journey)}
    else if(ev.key==='Escape')close()
    else if(ev.key==='+')map.zoom(1.55)
    else if(ev.key==='-')map.zoom(1/1.55)
  })
  followDisplay()
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)active?.autoPause()
    else if(Date.now()-lastRequest>15000)void poll()
  })
  clock();setInterval(clock,500)
  renderCard();tools();void poll(initialFeed)
  if(initial.preset){
    map.fit(journey.line,true,false)
    if(initial.mode==='map')reflectTrip(journey)
    else void play(initial.mode,journey,true)
  }
}
init().catch(()=>{
  app.innerHTML=`<div id="boot" role="alert"><p>${tr('地図を読み込めませんでした。接続を確認してください。','Unable to load the map. Check your connection.')}</p>
    <a href="">${tr('再読み込み','Reload')}</a></div>`
})
