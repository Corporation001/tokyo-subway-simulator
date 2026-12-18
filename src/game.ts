import type {Network,Journey,Vehicle} from './lines.ts'
import type {Mode} from './simulation.ts'
import type {WebGLRenderer} from 'three'
import type {StartMode} from './trip-links.ts'
import type {PlatformMode} from './platform-mode.ts'
import type {StartOptions,Boarding} from './platform.ts'
import {walkInput} from './walk-input.ts'
import './walk.css'
import type {RecordBook} from './records.ts'
export interface Host {
  back:()=>void
  chart:(line:Journey['line'],d:number,dir:Journey['dir'])=>void
  restart:(mode:StartMode,plan:Journey,options?:StartOptions)=>void
  select:(plan:Journey)=>void
  help:()=>void
  settings:()=>void
  records:RecordBook
  report:Report
  full:()=>void
  sound:()=>void
  vehicles:()=>{vehicles:Vehicle[];now:number}
}
export type CameraType='cab'|'passenger'|'window'|'exterior'|'front'

import {Course,type Tracks} from './course.ts'
import {nextFrame,type Report} from './preparation.ts'
import {endTripAudio} from './audio-session.ts'
import {Simulation} from './simulation.ts'
import {stationRun} from './services.ts'
import {freeRun,reflectTrip} from './trip-links.ts'
import {tripShare} from './share.ts'
import {sendTrip} from './share-ui.ts'
import {RailWorld} from './scene/world.ts'
import type {LightMode} from './scene/materials.ts'
import {RailAudio} from './audio.ts'
import {Hud,views} from './hud.ts'
import {bindDriveInput} from './drive-input.ts'
import {emergency,fullPower,notchStep} from './mascon.ts'
import {$,prefs,toast,savePrefs} from './ui.ts'
import {tr} from './i18n.ts'
import './hud.css'
import './mascon.css'

/** Own one local copy of a service. A later live observation must never
 * teleport a player or silently change their braking distance. */
export class Game {
  audioContext?:AudioContext
  private audio:RailAudio
  private net:Network
  private plan:Journey
  private mode:StartMode
  private platform?:PlatformMode
  private tracks!:Tracks
  private preparedEnd=0
  private pad!:ReturnType<typeof walkInput>
  private atEnd=false
  private clock=0
  private host:Host
  private game:HTMLElement
  private sim!:Simulation
  private world!:RailWorld
  private hud!:Hud
  private stage:'loading'|'on'|'pause'|'route'|'chart'|'finish'|'stepping'|'off'='loading'
  private keys=new Set<string>()
  private abort=new AbortController()
  private raf=0
  private last=0
  private rate=1
  private lastUiTime=0
  private lastObservation=-500
  private repeatKey=''
  private lastStep=0
  private releaseControl=()=>{}
  private hornOwner?:number|string
  private quality=prefs.quality
  private light=prefs.light
  constructor(net:Network,plan:Journey,mode:StartMode,audio:AudioContext|undefined,host:Host){
    this.net=net;this.plan={...plan};this.mode=mode;this.host=host
    this.audioContext=audio;this.audio=new RailAudio(audio,plan.line)
    this.game=$('#game')
  }
  private trackArrivals(){
    this.sim.driverAssist=prefs.assist
    // Joining a moving train cannot earn coverage for track behind us.
    const firstFull=this.sim.course.stations.find(st=>st.d>=this.sim.position)?.i
    let counted=0
    this.sim.events=name=>{
      this.audio.event(name,this.sim)
      if(name==='arrival'){
        const s=this.sim,result=s.results.at(-1)!
        const update=this.host.records.arrive(this.plan,result,s.distanceTravelled-counted,
          s.results.length===1?firstFull:result.from)
        counted=s.distanceTravelled
        this.hud.arrival(update)
      }
    }
  }
  async open(tracks:Tracks,options?:StartOptions,renderer?:WebGLRenderer){
    const report=this.host.report
    const initAudio=this.audio.init().then(()=>report('audio'))
    this.tracks=tracks
    const c=new Course(this.plan.line,this.plan.dir,tracks)
    const waiting=this.mode==='platform'
    const run=waiting?stationRun(c.line,this.plan.start,c.dir):this.plan
    this.sim=new Simulation(c,run,this.mode==='drive'?'drive':'ride')
    this.preparedEnd=this.sim.final.d
    this.trackArrivals()
    // WebKit may expose a coarse pointer even with maxTouchPoints set to zero.
    this.game.dataset.touch=String(navigator.maxTouchPoints>0||matchMedia('(any-pointer: coarse)').matches)
    this.clock=options?.clock??Date.now()
    this.hud=new Hud(this.game,this.sim,this.clock,renderer?.domElement)
    this.world=new RailWorld($<HTMLCanvasElement>('#view'),this.sim,this.net,this.mode==='drive'?'cab':'passenger',this.host.vehicles(),renderer)
    this.hud.view(this.world.mode)
    if(options?.boarding&&options.timings?.far)this.world.animatedStation=this.sim.current
    if(waiting){
      const {PlatformMode}=await import('./platform-mode.ts')
      if(this.abort.signal.aborted)return
      this.stand(new PlatformMode(this.net,c,this.sim.current,this.plan,this.reverseStop(),
        options?.turnback,this.clock,options?.timings))
    }
    this.world.onDrag=()=>{if(this.stage==='pause')this.world.render()}
    this.install()
    await Promise.all([this.world.open(report),initAudio])
    if(this.abort.signal.aborted)return
    if(options?.boarding&&!waiting){
      if(this.sim.mode==='ride')this.sim.dwell=Math.max(3,options.boarding.dwell??5)
      if(options.timings?.far)this.world.traffic?.resumeAt(this.sim.current.d,options.timings.far)
      this.world.board(this.sim,options.boarding)
      this.hud.view(this.world.mode,this.world.car)
    }
    this.updateHud()
    await nextFrame()
    if(!this.abort.signal.aborted&&this.world.renderer.getContext().isContextLost())throw Error('WebGL context lost')
  }
  begin(){
    if(this.abort.signal.aborted)return
    this.stage='on';this.last=performance.now()
    this.updateHud()
    this.frame(this.last)
    if(!this.audioContext||!this.audio.ready)toast(tr('音声を開始できませんでした。サウンド設定をご確認ください。','Audio couldn’t start. Check your sound settings.'))
  }
  private frame=(t:number)=>{
    if(this.stage==='off')return
    this.raf=requestAnimationFrame(this.frame)
    const dt=Math.max(0,(t-this.last)/1000)
    this.last=Math.max(t,this.last)
    if(this.stage!=='on')return
    // The integrator already substeps at 60 Hz. Consume the entire visible
    // frame interval, including a loading hitch. A long OS suspension is
    // a real pause, never an unseen drive past a station.
    if(dt>2){this.autoPause();return}
    const s=this.sim
    const pad=this.pad,platform=this.platform
    if(this.keys.size||pad.forward||pad.across){
      const n=(k:string)=>Number(this.keys.has(k))
      const forward=n('KeyW')-n('KeyS')+pad.forward,across=n('KeyD')-n('KeyA')+pad.across
      const speed=(platform&&this.keys.has('ShiftLeft')?3.25:1.57)*Math.min(dt,.12)/Math.max(1,Math.hypot(forward,across))
      const step=this.world.walk(forward*speed,across*speed)
      if(step){
        if(platform)this.board('ride',step)
        else void this.alight(step)
        return
      }
      if(platform&&platform.current.dir!==this.plan.dir)this.selectPlatform()
    }
    if(platform)platform.traffic.step(dt*this.rate)
    else{
      if(s.plan.train?.basis==='live'&&t-this.lastObservation>=300){
        const data=this.host.vehicles()
        s.observe(data.vehicles.find(v=>v.id===s.plan.train?.id),data.now,Date.now(),this.rate)
        this.lastObservation=t
      }
      s.step(dt*this.rate)
    }
    this.world.render(t)
    if(t-this.lastUiTime>40||dt===0){
      this.updateHud();this.lastUiTime=t
      this.playAudio()
    }
    if(!platform&&s.phase==='end'&&!this.atEnd)this.pause(true)
  }
  private updateHud(){
    if(this.platform)this.platform.update(this.rate)
    else this.hud.update(this.rate)
  }
  private playAudio(){
    const volume=prefs.muted?0:prefs.volume,paused=this.stage!=='on'
    if(this.platform)this.audio.updatePlatform(this.platform.view.sound(),paused,volume,this.rate)
    else if(this.sim&&this.world)this.audio.update(this.sim,this.world.mode,paused,volume,this.rate,this.world.listenerCar,this.world.traffic?.distance)
  }
  private reverseStop(){
    const {course:c,current}=this.sim
    return this.tracks[c.line.code][c.dir===1?1:0].stops.find(s=>s.i===current.i)
  }
  private stand(room:PlatformMode,walking=false){
    this.platform=room
    this.world.enterPlatform(room.view,walking)
    room.traffic.onEvent=(name,dir)=>this.audio.platformEvent(name,room.view.sound(),dir)
    room.mount()
  }
  private selectPlatform(){
    this.plan=this.platform!.plan
    this.host.select(this.plan)
    reflectTrip(this.plan,'platform')
  }
  private async alight(door:Boarding=this.world.nearestDoor){
    const s=this.sim
    if(this.platform||!s.canAlight||!['on','finish'].includes(this.stage))return
    this.clearInput()
    const stage=this.stage
    this.stage='stepping'
    try{
      const {PlatformMode,outboundPlan,turnbackDoor}=await import('./platform-mode.ts')
      if(this.abort.signal.aborted)return
      const plan=outboundPlan(s.plan,s.current)
      if(plan.dir!==s.course.dir){
        this.host.restart('platform',plan,{turnback:turnbackDoor(s,door),clock:this.clock+s.elapsed*1000})
        return
      }
      this.plan=plan
      const far=this.world.traffic?.laneAt(s.current.index)
      const room=new PlatformMode(this.net,s.course,s.current,plan,this.reverseStop(),door,this.clock+s.elapsed*1000,{far})
      if(this.hud.hidden)this.hud.toggle()
      this.stand(room,door.walk)
      this.selectPlatform()
      this.rate=1;this.resume();this.updateHud()
    }catch{
      if(this.abort.signal.aborted)return
      if(this.platform){this.host.back()}
      else{this.stage=stage;this.last=performance.now()}
      toast(tr('ホームを準備できませんでした。通信を確認してください。','Could not load the platform. Check your connection.'))
    }
  }
  private board(mode:Mode,seat=this.platform?.walker.boarding){
    const room=this.platform
    if(!room||!seat||!room.current.boardable||this.stage!=='on')return
    this.clearInput()
    const plan=room.plan
    const c=this.sim.course
    if(c.dir!==plan.dir){
      this.host.restart(mode,plan,{boarding:seat,clock:room.time,timings:{far:room.traffic.near}})
      return
    }
    const next=new Simulation(c,plan,mode)
    if(next.final.d>this.preparedEnd){
      // A former short working may never have loaded the next above-ground section.
      this.host.restart(mode,plan,{boarding:seat,clock:room.time,timings:{far:room.traffic.far}})
      return
    }
    if(mode==='ride')next.dwell=Math.max(3,seat.dwell??5)
    this.plan=plan;this.sim=next
    this.platform=undefined;this.atEnd=false;this.rate=1
    this.trackArrivals()
    this.world.board(next,seat)
    if(this.hud.hidden)this.hud.toggle()
    this.clock=room.time
    this.hud.board(next,this.clock);this.hud.view(this.world.mode,this.world.car)
    this.host.select(plan);reflectTrip(plan,mode)
    this.updateHud();this.last=performance.now();this.playAudio()
  }
  private transfer(i:number){
    const room=this.platform,plan=room?.choices[i]
    if(!room||!plan||this.stage!=='route')return
    const here=room.plan
    if(room.traffic.island&&plan.line===here.line&&plan.start===here.start){
      room.view.cross();this.selectPlatform();this.resume();this.updateHud()
    }else{
      const sameStation=plan.line===here.line&&plan.start===here.start
      const timings=sameStation&&room.traffic.far?{near:room.traffic.far,far:room.traffic.near}:undefined
      this.host.restart('platform',plan,{clock:room.time,timings})
    }
  }
  private install(){
    const signal=this.abort.signal
    this.pad=walkInput(this.game,signal,()=>this.stage==='on')
    const resize=()=>{this.world.resize();if(this.stage!=='loading')this.world.render()}
    window.addEventListener('resize',resize,{signal})
    window.addEventListener('keyup',e=>{
      this.keys.delete(e.code)
      if(e.code===this.repeatKey)this.repeatKey=''
      if(e.code===this.hornOwner)this.stopHorn()
    },{signal})
    this.game.addEventListener('pointerdown',e=>{
      if(e.pointerType==='touch'&&this.game.dataset.touch!=='true')this.game.dataset.touch='true'
      const horn=(e.target as HTMLElement).closest<HTMLElement>('#horn')
      if(!horn||e.button!==0||this.hornOwner!==undefined)return
      e.preventDefault()
      horn.setPointerCapture(e.pointerId)
      this.startHorn(e.pointerId)
    },{signal})
    const release=(e:PointerEvent)=>{if(this.hornOwner===e.pointerId)this.stopHorn()}
    window.addEventListener('pointerup',release,{signal})
    window.addEventListener('pointercancel',release,{signal})
    this.game.addEventListener('lostpointercapture',release,{signal})
    window.addEventListener('blur',()=>this.clearInput(),{signal})
    this.releaseControl=bindDriveInput(this.game,signal,
      ()=>this.stage==='on'&&!this.platform&&this.sim.canSetNotch?this.sim.notch:null,
      n=>{this.repeatKey='';this.setNotch(n)},
      (x,y)=>this.world.gripStops(x,y))
    this.game.addEventListener('click',e=>{
      const button=(e.target as HTMLElement).closest<HTMLButtonElement>('button')
      if(!button||button.disabled)return
      button.blur()
      const {act,view}=button.dataset
      if(act==='horn'){
        if(e.detail===0&&this.hornOwner===undefined){this.startHorn('click');this.stopHorn()}
        return
      }
      if(act==='transfer'){this.transfer(Number(button.dataset.choice));return}
      if(view&&!this.platform)this.view(view as CameraType)
      // The pointer path already stepped on press. Keep keyboard and AT clicks.
      if(e.detail>0&&(act==='brake'||act==='power'||act==='emergency'))return
      if(act)this.action(act)
    },{signal})
    this.game.addEventListener('contextmenu',e=>e.preventDefault(),{signal})
    $('#view').addEventListener('webglcontextlost',e=>{
      e.preventDefault();this.autoPause()
      toast(tr('3D 描画を中断しました。再開できない場合は、設定を軽量にしてやり直してください。','3D rendering stopped. If you can’t resume, lower the graphics quality in Settings and restart your trip.'),7000)
    },{signal})
  }
  private startHorn(owner:number|string){
    if(this.platform||this.stage!=='on'||this.sim.mode!=='drive'||this.hornOwner!==undefined)return
    this.hornOwner=owner
    this.audio.horn(true)
    $('#horn',this.game).setAttribute('aria-pressed','true')
  }
  private stopHorn(){
    if(this.hornOwner===undefined)return
    this.hornOwner=undefined
    this.audio.horn(false)
    $('#horn',this.game).setAttribute('aria-pressed','false')
  }
  private clearInput(){
    this.pad?.release();this.keys.clear();this.repeatKey='';this.releaseControl();this.stopHorn()
  }
  private setNotch(n:number){
    if(this.stage==='on'&&this.sim.setNotch(n)){
      this.audio.notch(this.sim)
      this.hud.update(this.rate)
    }
  }
  private view(mode:CameraType){
    this.stopHorn()
    this.pad.release();this.releaseControl()
    this.world.switchTo(mode);this.hud.view(mode,this.world.car);this.keys.clear();this.playAudio()
  }
  private speed(){this.rate=this.rate===1?2:this.rate===2?4:1;this.updateHud();this.playAudio()}
  private swap(){
    this.clearInput()
    const s=this.sim
    s.switchMode();this.hud.mode();this.view(s.mode==='ride'?'passenger':'cab')
    reflectTrip(this.plan,s.mode)
    this.hud.update(this.rate)
  }
  private action(k:string){
    const s=this.sim
    if(this.stage==='loading'||this.stage==='off'||this.stage==='stepping')return
    switch(k){
      case 'pause':case 'resume':this.togglePause();return
      case 'terminal-walk':
        if(this.stage==='finish'){this.atEnd=true;this.resume();this.view('passenger')}
        return
      case 'exit':this.host.back();return
      case 'alight':void this.alight();return
      case 'chart':this.toMap();return
      case 'line':this.route();return
      case 'route-close':this.resume();return
      case 'restart':this.host.restart(s.mode,this.plan);return
      case 'turn':this.host.restart(s.mode,stationRun(this.plan.line,s.final.i,this.plan.dir===1?-1:1,freeRun(this.plan).service?.id));return
      case 'copy-trip':case 'share-trip':
        if(this.stage==='pause'||this.stage==='finish')
          void sendTrip(this.platform?tripShare(location.href,this.platform.plan,'platform'):tripShare(location.href,s.plan,s.mode,s.results),k==='share-trip')
        return
      case 'settings':this.host.settings();return
      case 'help':this.host.help();return
      case 'full':this.host.full();return
      case 'sound':this.host.sound();return
    }
    if(this.stage!=='on')return
    if(this.platform){
      const room=this.platform
      switch(k){
        case 'board':this.board('ride');return
        case 'takeover':this.board('drive');return
        case 'speed':this.speed();return
        case 'hide':this.clearInput();this.hud.toggle();return
        case 'skip':case 'next':
          if(room.traffic.skip()){
            this.clearInput()
            room.view.lookAtTrack()
            this.last=performance.now();this.playAudio()
          }
          break
        case 'look':this.world.reset();break
        case 'cross':room.view.cross();this.selectPlatform();break
        case 'sit':room.view.sit();break
        default:return
      }
      this.updateHud();return
    }
    switch(k){
      case 'result':this.pause();break
      case 'hide':this.clearInput();this.hud.toggle();break
      case 'prev-car':case 'next-car':case 'seat':{
        this.clearInput()
        const car=this.world.car+(k==='prev-car'?-1:k==='next-car'?1:0)
        this.world.passengerChoice(car,k==='seat'?!this.world.sitting:this.world.sitting)
        this.hud.view(this.world.mode,this.world.car,this.world.sitting)
        this.playAudio()
        break
      }
      case 'speed':this.speed();break
      case 'follow':
        s.followEnabled=!s.followEnabled
        if(s.followEnabled)this.rate=1
        this.lastObservation=-500
        break
      case 'swap':this.swap();break
      case 'assist':
        prefs.assist=!prefs.assist;s.driverAssist=prefs.assist;savePrefs()
        toast(prefs.assist?tr('ブレーキ補助をオンにしました','Brake assist on'):tr('ブレーキ補助をオフにしました','Brake assist off'),1800);break
      case 'power':case 'brake':case 'neutral':case 'emergency':
        if(s.mode==='ride')return
        this.repeatKey='';this.releaseControl()
        return this.setNotch(k==='neutral'?0:k==='emergency'?emergency:s.notch+(k==='power'?1:-1))
      case 'door':
        if(s.mode==='ride')return
        this.repeatKey='';this.releaseControl()
        if(s.phase==='missed'||s.phase==='driving')s.recover()
        else s.useDoor()
        break
    }
    this.hud.update(this.rate)
  }
  key(ev:KeyboardEvent){
    if(this.stage==='off'||this.stage==='loading')return
    const code=ev.code
    const target=ev.target as HTMLElement
    if((code==='Space'||code==='Enter')&&target.closest('.share-actions,#leg-score,#pause-layer [data-do=records]')&&
       !target.closest('[hidden]'))return
    if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Tab'].includes(code)&&code!=='Tab')ev.preventDefault()
    if(code==='KeyE'&&!this.platform&&this.sim.canAlight){
      if(!ev.repeat)void this.alight()
      return
    }
    if(this.stage==='finish'&&(code==='Digit2'||code==='KeyP')){
      if(!ev.repeat)this.action('terminal-walk')
      return
    }
    if(code==='Escape'||code==='KeyP'){
      if(!ev.repeat)this.togglePause()
      return
    }
    if(this.stage!=='on')return
    if((this.platform||this.sim.mode==='ride'||this.world.riding&&this.sim.canAlight)&&
      ['KeyW','KeyS','KeyA','KeyD','ShiftLeft'].includes(code)){
      this.keys.add(code);return
    }
    if(this.platform){
      if(ev.repeat)return
      const actions:Record<string,string>={KeyE:'board',KeyC:'takeover',KeyH:'hide',KeyT:'speed',KeyL:'line',KeyG:'chart',
        KeyN:'skip',KeyR:'look',KeyX:'cross',KeyB:'sit'}
      if(actions[code])this.action(actions[code])
      return
    }
    if(code==='KeyK'||((ev.target as HTMLElement).id==='horn'&&(code==='Space'||code==='Enter'))){
      ev.preventDefault()
      if(!ev.repeat)this.startHorn(code)
      return
    }
    const delta=notchStep(code,prefs.powerKey)
    if(delta){
      if(!this.sim.canSetNotch)return
      if(ev.repeat&&(code!==this.repeatKey||performance.now()-this.lastStep<105))return
      this.releaseControl()
      this.repeatKey=code;this.lastStep=performance.now()
      return this.setNotch(this.sim.notch+delta)
    }
    if(ev.repeat)return
    if((ev.target as HTMLElement).id==='mascon'&&['Home','End','ArrowLeft','ArrowRight'].includes(code)){
      ev.preventDefault()
      this.clearInput()
      return this.setNotch(code==='Home'?emergency:code==='End'?fullPower:this.sim.notch+(code==='ArrowLeft'?-1:1))
    }
    const mapping:Record<string,string>={
      KeyN:'neutral',Space:'door',KeyB:'emergency',KeyC:'swap',KeyH:'hide',KeyT:'speed',KeyL:'line',KeyG:'chart'
    }
    if(mapping[code])return this.action(mapping[code])
    if(code==='KeyV')return this.view(views[(views.findIndex(v=>v[0]===this.world.mode)+1)%views.length][0])
    if(/^Digit[1-5]$/.test(code))return this.view(views[Number(code.slice(-1))-1][0])
    if(code==='KeyR'){this.releaseControl();this.world.reset()}
  }
  private pause(end=false){
    if(this.hud.hidden)this.hud.toggle()
    this.stage=end?'finish':'pause'
    this.clearInput();this.playAudio()
    if(this.platform)this.platform.pause()
    else this.hud.pause(end)
  }
  autoPause(){
    if(this.stage==='on')this.pause()
  }
  get onMap(){return this.stage==='chart'}
  toMap(){
    if(this.stage!=='on'&&this.stage!=='pause'&&this.stage!=='finish')return
    const s=this.sim
    this.stage='chart';this.clearInput();this.playAudio()
    if(this.platform)this.selectPlatform()
    this.host.chart(s.course.line,s.course.chainage(s.position),this.platform?.current.dir??s.course.dir)
  }
  clearRecordNotice(){
    if(this.platform)return
    this.hud.clearRecordNotice()
    if(this.stage==='pause'||this.stage==='finish')this.hud.pause(this.stage==='finish')
  }
  refreshLanguage(){
    if(!this.hud||!this.world||this.stage==='off')return
    this.hud.refreshLanguage()
    this.world.refreshLanguage()
    this.hud.view(this.world.mode,this.world.car,this.world.sitting)
    if(this.platform)this.platform.mount()
    this.updateHud()
    if(this.stage==='pause'||this.stage==='finish'){
      if(this.platform)this.platform.pause()
      else this.hud.pause(this.stage==='finish')
    }
    if(this.stage==='route')this.platform?this.platform.transferMenu():this.hud.route()
  }
  fromMap(){
    if(!this.onMap)return
    reflectTrip(this.plan,this.platform?'platform':this.sim.mode)
    this.world.resize()
    this.world.render()
    if(!this.platform&&this.sim.phase==='end'&&!this.atEnd)this.pause(true)
    else this.resume()
  }
  private togglePause(){
    if(this.stage==='on')this.pause(!this.platform&&this.sim.phase==='end')
    else if(this.stage==='pause'||this.stage==='route')this.resume()
  }
  private route(){
    this.stage='route';this.clearInput()
    $('#pause-layer').hidden=true
    if(this.platform)this.platform.transferMenu()
    else this.hud.route()
    this.playAudio()
  }
  private resume(){
    const focused=document.activeElement
    if(focused instanceof HTMLElement&&focused.closest('#pause-layer,#route-layer'))focused.blur()
    $('#route-layer').hidden=true;$('#pause-layer').hidden=true
    this.stage='on';this.last=performance.now()
    this.playAudio()
  }
  prepareLight(choice:typeof prefs.light){return this.world.prepareLight(choice)}
  applySettings(light?:LightMode){
    if(!this.world||!this.sim)return
    if(prefs.muted||!prefs.volume)this.stopHorn()
    if(light||this.quality!==prefs.quality||this.light!==prefs.light){
      this.world.updateSettings(light)
      this.quality=prefs.quality;this.light=prefs.light
      if(this.stage!=='loading')this.world.render()
    }
    this.sim.driverAssist=prefs.assist
    if(!this.platform&&(this.game.dataset.mascon!==prefs.mascon||this.game.dataset.powerKey!==prefs.powerKey)){
      this.clearInput()
      this.hud.controls()
      this.hud.update(this.rate)
    }
    if(this.stage==='pause'||this.stage==='finish'){
      if(this.platform)this.platform.pause()
      else this.hud.pause(this.stage==='finish')
    }
    this.playAudio()
  }
  dispose(reuse=false){
    this.stopHorn()
    this.stage='off';this.abort.abort();cancelAnimationFrame(this.raf)
    this.audio.dispose()
    if(!reuse)endTripAudio(this.audioContext)
    const keep=reuse&&this.world&&!this.world.renderer.getContext().isContextLost()
    this.world?.dispose(!!keep);this.game.replaceChildren()
    return keep?this.world.renderer:undefined
  }
}
