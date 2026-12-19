import * as T from 'three'
import type {Course,Platform} from '../course.ts'
import type {CameraType} from '../game.ts'
import {clamp, mix, smoothstep, type Network, type Vehicle} from '../lines.ts'
import type {Simulation} from '../simulation.ts'
import {assembleTrain,makeTrain,preloadTrainAds,type Train} from '../train/index.ts'
import {prefs,type Preferences} from '../ui.ts'
import {nextFrame,type Report} from '../preparation.ts'
import {Surfaces,lightingMode,type LightMode} from './materials.ts'
import {PI,type Batch} from './geometry.ts'
import {gapAt,isTube,trackSection} from './way.ts'
import {Station} from './station.ts'
import {platformFinishes} from './finishes.ts'
import {exterior} from './exterior.ts'
import {Film} from './post.ts'
import {daylight} from './daylight.ts'
import {Adaptation,metering,roofShadow} from './adaptation.ts'
import {ResolutionPolicy} from './adaptive.ts'
import {Skyline} from './cityscape.ts'
import {Traffic} from './traffic.ts'
import {Rivers} from './rivers.ts'
import {spans} from './bridges.ts'
import type {PlatformView} from './platform-view.ts'
import type {Boarding} from '../platform.ts'
import {cabinStep,closestDoor} from '../walking.ts'

const worldUp=new T.Vector3(0,1,0)
const len=60
const viewSettings={passenger:65,cab:68,window:61,exterior:53,front:67}
const dark=new T.Color(0x060b13),inside=new T.Color(0x15283d)
const buriedKey=new T.Vector3(-12,22,-12).normalize()
const deepFill=new T.Color(0xc4dfff)
export class RailWorld {
  renderer:T.WebGLRenderer
  film:Film
  scene=new T.Scene()
  camera=new T.PerspectiveCamera(65,16/9,.035,2410)
  train!:Train
  net:Network
  mode:CameraType
  sim:Simulation
  kit=new Surfaces()
  course:Course
  private stations=new Map<number,Station>()
  private track=new Map<number,Batch>()
  private core=-999
  private nextPreparation=0
  private city:Skyline
  private rivers:Rivers
  traffic?:Traffic
  platform?:PlatformView
  animatedStation?:Platform
  private snapshot?:{vehicles:Vehicle[],now:number}
  car=0
  sitting=false
  private aimSide=1
  get riding(){return this.mode==='passenger'||this.mode==='window'}
  get listenerCar(){return this.riding?this.car:0}
  private ambient=new T.HemisphereLight(0xe1edff,0x887568,1.1)
  private direct=new T.DirectionalLight(0xfff2d8,1.39)
  private lamp=new T.SpotLight(0xebf4ff,240,147,.38,.64,1.23)
  private fill=new T.SpotLight(0xe5ebff,78,46,.76,.86,1.48)
  private dots=[0,1,2,3].map(()=>new T.PointLight(0xffedce,10,12,1.75))
  private bounce=new T.PointLight(0xd4edff,6,9,1.96)
  private fog=new T.FogExp2(0x070c12,.012)
  private pmrem?:T.PMREMGenerator
  private env?:T.WebGLCubeRenderTarget
  private localEnv?:T.WebGLCubeRenderTarget
  private reflectionAt=-1
  private shadowPlane=new T.PlaneGeometry()
  private contacts:T.Mesh[]=[]
  private day:LightMode='day'
  private lightRequest=0
  private outside:boolean
  private rot={x:0,y:0}
  private fov=0
  private eyeDistance=0
  private portals:{at:number;out:number}[]=[]
  private bridges:ReturnType<typeof spans>
  private point=new T.Vector3()
  private focus=new T.Vector3()
  private resolution=new ResolutionPolicy()
  private eye=new Adaptation()
  private reduced=matchMedia('(prefers-reduced-motion: reduce)')
  private closed=false
  private loaded=false
  private canvas:HTMLCanvasElement
  private offset=0
  private seat=0
  private crossing?:{origin:T.Vector3;since?:number}
  private signal=new AbortController()
  onDrag:()=>void=()=>{}
  constructor(canvas:HTMLCanvasElement,sim:Simulation,net:Network,mode:CameraType,feed?:{vehicles:Vehicle[],now:number},renderer?:T.WebGLRenderer){
    this.canvas=canvas;this.snapshot=feed
    this.renderer=renderer??new T.WebGLRenderer({canvas,powerPreference:'high-performance',antialias:false,alpha:false,stencil:false})
    this.renderer.info.autoReset=false
    this.renderer.shadowMap.enabled=prefs.quality!=='low'
    this.renderer.shadowMap.type=T.PCFShadowMap
    this.renderer.toneMapping=T.NoToneMapping
    this.renderer.outputColorSpace=T.SRGBColorSpace
    this.film=new Film(this.renderer)
    this.sim=sim;this.course=sim.course;this.net=net;this.mode=mode
    this.outside=this.course.needsExterior(sim.position,sim.final.d)
    this.bridges=spans(this.course).filter(b=>b.truss)
    if(this.outside)this.kit.daylight.attach(this.scene,this.film.colorSpace==='SDR')
    for(const [i,[at,under]] of sim.course.track.zones.entries()){
      if(i&&sim.course.track.zones[i-1][1]!==under)this.portals.push({at,out:under?-1:1})
    }
    this.city=new Skyline(this.scene,this.kit,this.course)
    this.rivers=new Rivers(this.course,this.kit,this.scene)
    this.scene.fog=this.fog
    this.direct.castShadow=true
    this.direct.shadow.mapSize.set(2048,2048)
    Object.assign(this.direct.shadow.camera,{top:16,bottom:-16,left:-16,right:16,near:1,far:64})
    this.direct.shadow.camera.updateProjectionMatrix()
    this.direct.shadow.bias=-.00027;this.direct.shadow.normalBias=.014;this.direct.shadow.radius=4.2
    this.lamp.castShadow=true
    this.lamp.shadow.mapSize.set(1024,1024)
    this.lamp.shadow.bias=-.00026;this.lamp.shadow.normalBias=.021;this.lamp.shadow.radius=2.1
    this.scene.add(this.ambient,this.direct,this.direct.target,this.lamp,this.lamp.target,this.fill,this.fill.target,this.bounce,...this.dots)
    this.resize()
    this.attach()
  }
  async open(report:Report){
    this.day=lightingMode(prefs.light)
    // Car printing and the station probe have independent inputs. Build them
    // while the larger batches of track textures are still in flight.
    const lighting=this.prepareEnvironment(report)
    const train=this.prepareTrain(report)
    const scenery=this.outside?Promise.all([this.city.load(),this.rivers.load(this.day)]):Promise.resolve()
    // Spread the first platform's texture uploads over the transfer period.
    // Materials for later stations stay on their normal upload path.
    const early=new Set(['bed','cement','grime','granite'])
    if(this.course.tunnel(this.sim.position))early.add('liner')
    let queue=Promise.resolve()
    const prime=(key:string,texture:T.Texture)=>{
      if(!early.has(key))return Promise.resolve()
      return queue=queue.then(async()=>{
        if(this.closed)return
        await nextFrame()
        if(!this.closed)this.renderer.initTexture(texture)
      })
    }
    // Download in parallel. Wait for the station probe's radiance layout
    // before filtering the outdoor panorama.
    const sky=this.outside?Promise.all([this.kit.loadSky(this.day),lighting]).then(()=>{
      if(!this.closed)this.prepareSky(this.day)
    }):undefined
    // Start linking the coach shaders before building the station geometry.
    // Wait for the probe and the final light count first.
    const carPrograms=Promise.all([lighting,train]).then(()=>{
      if(!this.closed)this.film.prepare(this.scene,this.camera,this.train.cars[0],true)
    })
    await Promise.all([
      carPrograms,sky,scenery.then(()=>report('scenery')),
      this.kit.load({progress:v=>report('surfaces',v),prime,ginza:this.course.line.code==='G',
        outside:this.outside,light:this.day,finishes:platformFinishes(this.course,this.sim.position,this.sim.final.d)})
    ])
    await nextFrame()
    if(this.closed)return
    const buildings=this.city.prepare(this.day)
    try{
      this.placeTrack()
      let start=performance.now()
      for(const station of this.stations.values()){
        while(station.pending){
          if(performance.now()-start>=12){
            await nextFrame()
            if(this.closed)return
            start=performance.now()
          }
          station.prepare()
        }
      }
      this.advance()
      this.locate()
      this.lights(false)
      report('platform')
      await nextFrame()
      if(this.closed)return
      await this.film.prepare(this.scene,this.camera)
    }finally{buildings?.dispose()}
    if(this.closed)return
    report('shaders')
    await nextFrame()
    if(this.closed)return
    this.lights()
    report('frame',.5)
    await nextFrame()
    if(this.closed)return
    this.loaded=true
    this.render()
    report('frame')
  }
  private async prepareEnvironment(report:Report){
    const pmrem=this.pmrem=new T.PMREMGenerator(this.renderer)
    await Promise.all([
      this.kit.loadStation(),
      nextFrame().then(()=>{if(!this.closed)this.film.preparePasses(this.camera,pmrem)})
    ])
    await nextFrame()
    if(this.closed)return
    this.env=this.pmrem.fromEquirectangular(this.kit.stationEnv!)
    this.scene.environment=this.env.texture
    this.kit.releaseStationSource()
    await nextFrame()
    if(this.closed)return
    if(this.film.colorSpace==='HDR'&&prefs.quality!=='low')this.film.blendProbe(this.env,this.env,.5)
    report('lighting')
  }
  private async prepareTrain(report:Report){
    const sim=this.sim
    const ads=preloadTrainAds().then(()=>report('ads'))
    const fonts=Promise.all([
      document.fonts.load('700 45px "Noto Sans JP Variable"',sim.course.line.stops.map(s=>s.name).join('')+'出口停先発各駅停車方面号車優先席'),
      document.fonts.load('700 45px "Inter Variable"','1234567890 TOKYO SUBWAY'),
      document.fonts.load('600 30px "Barlow Condensed"','0123456789 ABC Ginza')
    ])
    await Promise.all([ads,fonts.then(()=>report('fonts'))])
    await nextFrame()
    if(this.closed)return
    const parts=assembleTrain(...this.trainPlan())
    let start=performance.now()
    let step=parts.next()
    while(!step.done){
      report('train',step.value)
      if(performance.now()-start>=12){
        await nextFrame()
        if(this.closed)return
        start=performance.now()
      }
      step=parts.next()
    }
    this.buildTrain(step.value)
    report('train',.65)
    await nextFrame()
    if(this.closed)return
    this.train.warmPrints(this.renderer)
    report('train',.80)
    await nextFrame()
    if(this.closed)return
    if(this.snapshot)this.traffic=new Traffic(this.scene,this.course,sim.position,this.snapshot.vehicles,this.snapshot.now)
    this.contacts=this.train.cars.map(()=>{
      const mesh=new T.Mesh(this.shadowPlane,this.kit.material('shadow'))
      mesh.scale.set(this.train.width*1.83,this.train.length*1.57,1)
      mesh.renderOrder=1
      this.scene.add(mesh)
      return mesh
    })
    this.switchTo(this.mode)
    report('train')
  }
  private trainPlan():Parameters<typeof makeTrain>{
    const sim=this.sim
    return [this.course.line.code,sim.destination,sim.plan.train?.number??'21S',this.course.line.stops,
      {calls:sim.calls.map(st=>st.stop),type:sim.service}]
  }
  private buildTrain(train=makeTrain(...this.trainPlan())){
    this.train=train
    this.train.setInteriorCar(this.listenerCar)
    this.scene.add(...this.train.cars)
    for(const car of this.train.cars)car.traverse(o=>{
      if(o instanceof T.Mesh){
        o.castShadow=!o.material.transparent
        o.receiveShadow=true
      }
    })
  }
  refreshLanguage(){
    this.train?.refreshLanguage()
    for(const station of this.stations.values())station.labels.refreshLanguage()
  }
  /** Printed textures and signs depend on the railway identity. Rebuild
   * only their owners, preserving the exact trip, opposite traffic, camera
   * pose, audio clock and interior selection, including while paused. */
  refreshIdentity(){
    if(!this.loaded||this.closed)return
    this.train.dispose()
    this.buildTrain()
    this.traffic?.refreshIdentity()
    for(const s of this.stations.values())s.dispose()
    this.stations.clear()
    this.core=-999
    this.reflectionAt=-1
    this.render()
  }
  gripStops(x:number,y:number){
    if(!this.loaded||this.platform||this.mode!=='cab'||prefs.mascon!=='slider')return
    const {left,top,width,height}=this.canvas.getBoundingClientRect()
    const hit=new T.Vector2((x-left)*2/width-1,1-(y-top)*2/height)
    return this.train.gripStops(this.camera,hit)?.map(v=>top+(1-v)*height/2)
  }
  private attach(){
    const signal=this.signal.signal
    const c=this.canvas
    const pointers=new Map<number,[number,number]>()
    let previous=0
    c.addEventListener('pointerdown',e=>{
      c.setPointerCapture(e.pointerId);pointers.set(e.pointerId,[e.clientX,e.clientY]);previous=0
    },{signal})
    c.addEventListener('pointermove',e=>{
      const p=pointers.get(e.pointerId)
      if(!p)return
      const dx=e.clientX-p[0],dy=e.clientY-p[1]
      pointers.set(e.pointerId,[e.clientX,e.clientY])
      if(pointers.size===2){
        const [a,b]=[...pointers.values()]
        const dist=Math.hypot(a[0]-b[0],a[1]-b[1])
        if(previous)this.fov=clamp(this.fov-(dist-previous)*.22,-29,22)
        previous=dist
      }else{
        this.look(dx,dy)
      }
      this.onDrag()
    },{signal})
    for(const k of ['pointerup','pointercancel','lostpointercapture'] as const)c.addEventListener(k,e=>pointers.delete(e.pointerId),{signal})
    c.addEventListener('wheel',e=>{e.preventDefault();this.fov=clamp(this.fov+e.deltaY*.029,-29,22);this.onDrag()},{signal,passive:false})
    c.addEventListener('dblclick',()=>{this.reset();this.onDrag()},{signal})
  }
  look(dx:number,dy:number){
    if(this.platform){this.platform.look(dx,dy);return}
    this.rot.x+=dx*.00435;this.rot.y=clamp(this.rot.y+dy*.0038,-1.18,1.18)
    if(this.mode==='cab'||this.mode==='front')this.rot.x=clamp(this.rot.x,-1.46,1.46)
  }
  switchTo(mode:CameraType){
    this.mode=mode;this.fov=0;this.rot={x:0,y:0};this.offset=0;this.seat=0
    this.train?.setInteriorCar(this.listenerCar)
    this.sitting=false
    this.aimSide=(this.sim.stopped?this.sim.current:this.sim.target).side
  }
  passengerChoice(index:number,sitting:boolean){
    this.car=clamp(index,0,this.train.cars.length-1)
    this.train.setInteriorCar(this.car)
    if(this.mode==='window'&&sitting)this.switchTo('passenger')
    this.sitting=sitting;this.offset=0;this.seat=0;this.rot={x:0,y:0}
    this.train.cars[this.car].traverse(o=>{
      if(o instanceof T.Mesh){o.castShadow=!o.material.transparent;o.receiveShadow=true}
    })
  }
  private get origin(){
    const t=this.train
    return this.mode==='window'?{x:.12*this.aimSide,z:t.doors.at(-1)!-.08}:t.passenger
  }
  private get passengerYaw(){return this.rot.x-(this.mode==='window'?this.aimSide*1.32:0)}
  get nearestDoor(){
    const spec=this.course.line.train
    const car=this.riding?this.car:0
    const d=(spec.count*.5-car-.5)*spec.length-(this.riding?this.origin.z+this.offset:spec.doors.at(-1)!)
    return closestDoor(spec,d)
  }
  walk(forward:number,across:number):Boarding|undefined{
    if(this.platform)return this.platform.walk(forward,across)
    if(!this.riding||this.sitting)return
    const {x,z}=this.origin,yaw=this.passengerYaw,cs=Math.cos(yaw),sn=Math.sin(yaw)
    const pos={d:-z-this.offset,x:x+this.seat}
    const s=this.sim
    const exit=cabinStep(this.course.line.train,this.car,pos,forward*cs+across*sn,across*cs-forward*sn,
      s.canAlight?s.current.side:0)
    this.offset=-pos.d-z;this.seat=pos.x-x
    return exit
  }
  enterPlatform(view:PlatformView,walking=false){
    if(this.loaded&&view.timetable.far)this.traffic?.alignAt(view.st.d,view.timetable.far)
    if(walking){
      view.facing=-this.passengerYaw;view.pitch=this.rot.y-.085
      this.crossThreshold()
    }
    this.platform=view;this.fov=0
    const existing=this.stations.get(view.st.index)
    if(existing&&!existing.fixtures){
      existing.dispose(true);this.stations.delete(view.st.index)
      this.core=-999
    }
    if(this.loaded)this.render()
  }
  board(sim:Simulation,seat:Boarding){
    const platform=this.platform
    if(platform){
      this.traffic?.resumeAt(platform.st.d,platform.timetable.far)
      this.platform=undefined
      this.nextPreparation=0
      const previous=this.sim
      this.sim=sim
      // The active consist already carries this destination and stop list.
      // Retire only stations whose service boards would be wrong.
      for(const [key,station] of this.stations){
        const st=station.st
        if(st.index<=sim.current.index)continue
        if(previous.final===sim.final&&previous.service===sim.service&&
          previous.calls.includes(st)===sim.calls.includes(st))continue
        station.dispose();this.stations.delete(key);this.core=-999
      }
      for(const car of this.train.cars)car.visible=true
      for(const shadow of this.contacts)shadow.visible=true
    }
    this.car=sim.mode==='drive'?0:seat.car
    if(seat.walk&&platform)this.crossThreshold()
    this.switchTo(sim.mode==='drive'?'cab':'passenger')
    if(sim.mode==='ride'){
      this.passengerChoice(this.car,false)
      this.offset=this.train.doors[seat.door]-this.origin.z
      // A vestibule at the leading end faces back along the saloon.
      if(this.train.doors[seat.door]<0)this.rot.x=Math.PI
      if(seat.walk){
        this.seat=sim.current.side*(this.train.width*.5-.31)-this.origin.x
        this.rot.x=platform?-platform.facing:sim.current.side*Math.PI*.5
        this.rot.y=(platform?.pitch??-.08)+.089
      }
    }
    this.render()
  }
  private crossThreshold(){
    // Interpolate only the short, aligned step over the sill. A button
    // selection can be many cars away and must never pass through a wall.
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
      this.crossing={origin:this.camera.position.clone()}
  }
  reset(){
    if(this.platform)this.platform.lookAtTrack()
    this.fov=0;this.rot={x:0,y:0};this.offset=0;this.seat=0
  }
  resize(w?:number,h?:number){
    if(!w||!h){w=this.canvas.clientWidth||window.innerWidth;h=this.canvas.clientHeight||window.innerHeight}
    const quality=prefs.quality
    const ratio=Math.min(quality==='high'?2:quality==='low'?1:1.55,devicePixelRatio||1)
    const cap=quality==='high'?4200000:quality==='low'?960000:2500000
    const m=this.resolution.scale*Math.min(ratio,Math.sqrt(cap/(w*h)))
    const width=Math.round(w*m),height=Math.round(h*m)
    this.renderer.setSize(width,height,false);this.film.resize(width,height,quality!=='low',quality==='low'?0:4)
    this.kit.reflections.resize(width,quality==='low'?height:0)
    this.camera.aspect=w/h;this.camera.updateProjectionMatrix()
  }
  private prepareSky(mode:LightMode){
    const sky=mode==='day'?this.kit.sky:this.kit.darkSky
    if(!this.closed&&this.outside&&this.env)this.kit.daylight.prepare(mode,sky,()=>new T.PMREMGenerator(this.renderer),this.env)
  }
  async prepareLight(choice:Preferences['light']){
    const mode=lightingMode(choice),request=++this.lightRequest
    const sky=mode==='day'?this.kit.sky:this.kit.darkSky
    if(this.outside&&!sky&&!this.closed){
      await Promise.all([this.kit.loadSky(mode),this.prepareFacades(mode)])
      // Present a frame between decoding the HDR and rebuilding the skyline.
      await nextFrame()
      await nextFrame()
    }
    // The settings menu can change again before an HDR fetch returns.
    // Keep the decoded source for retry, but only filter the chosen sky.
    if(this.closed||request!==this.lightRequest)return mode
    this.prepareSky(mode)
    this.rivers.prepareLight(mode)
    return mode
  }
  private async prepareFacades(mode:LightMode){
    if(!this.kit.daylight.visible)return
    await nextFrame()
    if(this.closed)return
    // Prepare only the new building materials while the sky is in flight.
    const sample=this.city.prepare(mode)
    if(!sample)return
    try{
      await this.film.prepare(this.scene,this.camera,sample.group)
      for(const part of sample.group.children){
        if(!(part instanceof T.Mesh)||!part.material.emissiveMap)continue
        await nextFrame()
        if(this.closed)return
        this.renderer.initTexture(part.material.emissiveMap)
      }
    }finally{sample.dispose()}
  }
  updateSettings(mode=this.day){
    this.day=mode
    this.reflectionAt=-1
    this.renderer.shadowMap.enabled=prefs.quality!=='low'
    this.resolution.reset()
    this.resize()
  }
  private placeTrack(){
    const c=this.course,d=this.platform?.st.d??this.sim.position,key=Math.floor(d/len)
    if(key!==this.core){
      this.core=key
      const back=Math.ceil((c.halfTrain+(this.platform?345:105))/len),front=Math.ceil((c.halfTrain+330)/len)
      for(const [i,b] of this.track)if(i<key-back||i>key+front){b.dispose();this.track.delete(i)}
      for(let i=key-back;i<=key+front;i++){
        if(!this.track.has(i)){
          const b=trackSection(c,this.kit,i*len,(i+1)*len)
          this.track.set(i,b);this.scene.add(b.group)
        }
      }
      for(const [i,b] of this.stations)if(b.st.d<d-340||b.st.d>d+740){b.dispose();this.stations.delete(i)}
      for(const s of c.stations)if(s.d>=d-290&&s.d<d+680&&!this.stations.has(s.index)){
        const run=s.index>=this.sim.calls[0].index&&s.index<=this.sim.final.index?
          {type:this.sim.service,destination:this.sim.final.stop,pass:!this.sim.calls.includes(s)}:undefined
        const walkable=s===this.platform?.st||s===this.animatedStation
        const station=new Station(c,this.kit,s,this.net,this.scene,this.renderer,run,walkable,this.platform?.otherNumber)
        this.stations.set(s.index,station)
      }
    }
  }
  private advance(){
    this.placeTrack()
    const platform=this.platform
    const d=platform?.st.d??this.sim.position
    let budget=this.sim.elapsed>=this.nextPreparation
    for(const s of this.stations.values()){
      if(s.pending){
        const immediate=!this.loaded||s.st.d-d<435
        if(budget||immediate){
          s.prepare(immediate)
          // Space the canvas uploads out along the approach. The near-field
          // deadline still forces a complete platform even after a jump.
          this.nextPreparation=this.sim.elapsed+.04
          budget=false
        }
      }
      if(s.pending)continue
      if(platform&&s.st===platform.st){
        platform.attach(s,this.camera.aspect)
        const {near,far}=platform.timetable
        s.update(near.doors,far?.doors)
      }else s.update(!platform&&s.st.index===this.sim.current.index?this.sim.doors:0,
        s.fixtures?this.traffic?.screenDoors(s.st.index):0)
    }
    if(this.outside&&this.loaded&&!platform&&!this.sim.stopped)this.city.primeApproach(d,this.day,this.renderer)
    this.city.update(d,this.day)
    this.rivers.update(d,this.sim.elapsed+(platform?.timetable.elapsed??0),this.day,platform?0:this.sim.speed)
  }
  private locate(){
    if(this.platform){
      this.eyeDistance=this.platform.render(this.camera,this.fov,this.train,this.contacts,this.traffic)
      return
    }
    const sim=this.sim,c=this.course,d=sim.position,t=this.train
    const front=d+c.halfTrain
    const moving=Math.min(1,sim.speed*.12),time=sim.elapsed
    const strength=prefs.shake?moving:0
    for(let i=0;i<t.cars.length;i++){
      const car=t.cars[i],pos=front-t.length*(i+.5),p=c.coach(pos)
      const yaw=p.yaw
      const sway=strength*(Math.sin((time+i*.3)*4.7)*.003+Math.sin(pos*.59)*.0019+Math.sin(pos*.32)*.0015)
      const cant=clamp(c.curvature(pos)*sim.speed**2*.014,-.036,.036)
      car.position.set(p.x,p.y+Math.cos(pos*3.87)*strength*.0017,p.z)
      car.rotation.set(p.pitch+strength*Math.sin(time*3.8)*.0008,yaw,sway-cant,'YXZ')
      const contact=this.contacts[i]
      contact.position.copy(car.position);contact.position.y+=.034
      contact.rotation.set(p.pitch-PI/2,yaw,0,'YXZ')
    }
    t.update(sim.velocity,sim.notch,sim.left,sim.right,time,sim.stopped?sim.current.stop.name:sim.target.stop.name,sim.stopped,sim.lineSpeed)
    const a=t.cars[this.listenerCar]
    const camera=this.camera,mode=this.mode
    const small=Math.max(0,1.28-camera.aspect)
    camera.fov=clamp(viewSettings[mode]+this.fov+small*17,25,92)
    camera.updateProjectionMatrix()
    const face=sim.stopped?sim.current.side:mix(sim.current.side,sim.target.side,smoothstep(.24,.76,sim.progress))
    const turn=this.rot.x
    const tilt=this.rot.y
    if(mode==='exterior'){
      const {x:delta,d:pd,height}=exterior(c,front,face,turn,tilt,small)
      this.eyeDistance=pd
      const p=c.place(pd,delta,height)
      this.point.set(p.x,p.y,p.z)
      const a=c.place(front-1.62,delta*.24,t.height*.5+tilt*.9)
      this.focus.set(a.x,a.y,a.z)
      camera.position.copy(this.point);camera.up.copy(worldUp);camera.lookAt(this.focus)
    }else{
      let yaw=0,pitch=0
      if(mode==='cab'){this.point.copy(t.cab);pitch=-.127}
      if(mode==='front'){this.point.set(0,t.floor+1.36,-t.length/2-.22);pitch=-.046}
      if(mode==='passenger'){
        this.point.copy(t.passenger);pitch=-.089
        if(this.sitting){
          this.point.set(-this.aimSide*(t.width/2-.432),t.floor+1.13,t.doors.length===4?0:(t.doors[1]+t.doors[2])/2)
          yaw=-this.aimSide*1.16;pitch=-.012
        }
      }
      if(mode==='window'){this.point.set(.12*this.aimSide,t.floor+1.4,t.doors.at(-1)!-.08);yaw=-this.aimSide*1.32;pitch=-.04}
      if(this.riding&&!this.sitting){this.point.z+=this.offset;this.point.x+=this.seat}
      this.eyeDistance=front-(this.listenerCar+.5)*t.length-this.point.z
      camera.position.copy(this.point).applyQuaternion(a.quaternion).add(a.position)
      camera.quaternion.copy(a.quaternion)
      camera.rotateY(yaw+turn)
      camera.rotateX(clamp(pitch+tilt-.0015*sim.accel,-1.46,1.46))
    }
  }
  private windows(train:Train,camd:number,s:Platform,at:ReturnType<Course['frame']>,other=false){
    const w=train.windows,source=daylight[this.day],sun=source.direction
    w.sun.set(sun.x,sun.y,sun.z,this.day==='dusk'?1.37:this.day==='day'?1:.068)
    w.tint.copy(source.beam)
    w.portal.copy(this.kit.reflections.opening)
    // Project the retaining wall's edge back onto the side of the coach.
    // A low sun cannot shine through the concrete as the line descends.
    const across=at.dx*sun.z-at.dz*sun.x
    const adjacent=(across>0)!==other?gapAt(this.course,camd):0
    const top=this.course.surfaceLevel(camd)-at.y+.9
    w.portal.w=top-train.floor-(2.64+adjacent-train.width*.5)*sun.y/Math.max(.08,Math.abs(across))
    if(Math.abs(s.d-camd)<s.half+245){
      const p=this.course.frame(s.d)
      w.platform.set(p.dx,p.dz,-(p.dx*p.x+p.dz*p.z),s.half)
    }else w.platform.set(0,0,500,0)
    w.bridge.w=0
    for(const {a,b} of this.bridges){
      if(camd<a-250||camd>b+250)continue
      w.bridge.set(at.dx,at.dz,camd-a-at.x*at.dx-at.z*at.dz,2.89+adjacent)
      break
    }
  }
  private lights(probes=true,now?:number){
    const c=this.course,platform=this.platform
    const head=(platform?platform.st.d+platform.timetable.near.position:this.sim.position)+c.halfTrain
    const camd=this.eyeDistance
    const s=c.nearest(camd),pt=c.frame(camd)
    const underground=c.tunnel(camd)
    const station=1-smoothstep(s.half-2,s.half+19,Math.abs(camd-s.d))
    const light=this.day,nightTime=light==='night',twilight=light==='dusk'
    const source=daylight[light]
    // Camera-relative grading also follows a rear passenger still in the
    // tunnel when the cab has already emerged. The sky can be visible long
    // before direct sun reaches the current eye position.
    let ray=underground?-Infinity:Infinity
    const {opening,spill,rail}=this.kit.reflections
    opening.set(0,0,underground?-500:500,0)
    for(const gate of this.portals){
      const distance=(camd-gate.at)*gate.out
      if(Math.abs(distance)>=Math.abs(ray)||Math.abs(distance)>320)continue
      ray=distance
      const at=c.frame(gate.at)
      opening.set(at.dx*gate.out,at.dz*gate.out,-(at.dx*at.x+at.dz*at.z)*gate.out,0)
    }
    const outside=smoothstep(-19,17,ray),sky=smoothstep(-210,-42,ray)
    const sun=source.direction
    const shade=roofShadow(opening.x*sun.x+opening.y*sun.z,sun.y)
    const beam=smoothstep(-7+shade,12+shade,ray)
    const daylightReach=(1-outside)*smoothstep(-152,-42,ray)
    spill.set(source.sky.r,source.sky.g,source.sky.b,0)
      .multiplyScalar(daylightReach*(nightTime?.033:twilight?.38:1.56))
    spill.w=beam*(1-smoothstep(12,128,ray))*(nightTime?.12:.74)
    rail.set(camd,2.75/Math.max(1,this.camera.position.y-pt.y),.067*(1-outside),.41*(1-outside)*(.94-.61*station))
    this.windows(this.train,camd,s,pt)
    if(this.traffic)this.windows(this.traffic.model,camd,s,pt,true)
    const skyMap=light==='day'?this.kit.sky:this.kit.darkSky
    this.scene.background=dark
    this.scene.backgroundIntensity=sky
    this.scene.backgroundRotation.y=source.yaw
    const map=this.kit.daylight.update(light,skyMap,sky)
    // The opening is shaded at the lintel. Change the source there, at zero
    // specular strength, without drawing a second set of reflection faces.
    const exterior=map&&outside>.38
    const probe=exterior?map:this.env!
    this.scene.environment=probe.texture
    this.scene.environmentRotation.y=exterior?source.yaw:PI*.25
    this.scene.environmentIntensity=exterior?source.reflection*smoothstep(.38,1,outside):
      (.065+.285*station)*(1-smoothstep(0,.38,outside))
    const deep=s.stop.code==='E28'
    const rim=light==='day'?.58*(1-smoothstep(0,62,ray)):0
    this.ambient.intensity=mix(.14+(deep?.62:.86)*station,nightTime?.16:twilight?.72:1.41+rim,outside)
    this.ambient.color.set(0xd5e7ff)
    if(deep)this.ambient.color.lerp(deepFill,station)
    this.ambient.color.lerp(source.sky,outside)
    this.ambient.groundColor.set(0x708cab).lerp(source.ground,outside)
    this.direct.target.position.set(pt.x,pt.y,pt.z)
    this.direct.position.copy(buriedKey).lerp(source.direction,smoothstep(.18,.93,sky)).setLength(29).add(this.direct.target.position)
    this.direct.intensity=mix(.051*(1-sky)+1.28*station,source.power,beam)
    this.direct.color.set(0xebf5ff).lerp(source.beam,beam)
    const luminaire=(light:T.SpotLight,start:number,end:number,sy:number,ey:number)=>{
      const a=c.frame(start),b=c.frame(end)
      light.position.set(a.x,a.y+sy,a.z);light.target.position.set(b.x,b.y+ey,b.z)
    }
    luminaire(this.lamp,head+.33,head+29,2.6,1.35)
    luminaire(this.fill,head+.53,head+12,1.37,.67)
    this.lamp.intensity=mix(143-98*station,nightTime?124:8,outside)
    this.fill.intensity=mix(55-22*station,nightTime?51:4,outside)
    if(platform&&!platform.timetable.near.visible)this.lamp.intensity=this.fill.intensity=0
    // Recycle a fitting only where its falloff is zero on BOTH ends.
    const m=Math.floor((camd-1.25)/7.5)
    for(let i=0;i<this.dots.length;i++){
      const light=this.dots[i],n=m+i-1
      const dist=n*7.5+1.25
      const at=c.nearest(dist)
      const inStation=Math.abs(at.d-dist)<at.half
      const side=n%2===0?-1:1
      const x=inStation?(n%2===0?at.side*(at.edge+.82):-at.side*1.18):side*(isTube(c,dist)?1.94:side>0?gapAt(c,dist)+1.93:1.94)
      const pos=c.place(dist,x,inStation?3.98:2.55)
      light.color.set(inStation?n%2?0xddeeff:0xfff7e6:n%9===0?0xffd99b:0xcce6ff)
      light.position.set(pos.x,pos.y,pos.z)
      light.intensity=(inStation?19.6:3.6)*(c.tunnel(dist)?1:inStation?.42:0)*(1-smoothstep(9,15,Math.abs(dist-camd)))
    }
    const centre=this.train.cars[this.listenerCar].position
    this.bounce.position.copy(centre).y+=this.train.floor+1.82
    this.bounce.intensity=.92+.84*station
    const air=light==='day'?smoothstep(-81,39,ray):smoothstep(-43,16,ray)
    this.fog.color.copy(dark).lerp(inside,station*.82).lerp(source.haze,.38*air+.62*outside)
    this.fog.density=mix(.0157-.0057*station,source.density,air)
    const reduced=this.reduced.matches
    this.film.exposure=this.eye.sample(metering(light,station,ray,reduced),now,reduced)
    if(probes&&station>.02&&prefs.quality!=='low'&&this.film.colorSpace==='HDR'){
      if(this.reflectionAt!==s.index)this.captureEnvironment(s.index,s.d)
      if(this.localEnv){
        const blend=smoothstep(.02,.96,station)
        this.scene.environment=this.film.blendProbe(probe,this.localEnv,blend,this.scene.environmentRotation.y)
        this.scene.environmentRotation.y=0
        this.scene.environmentIntensity=mix(this.scene.environmentIntensity,.16+.52*station,blend)
      }
    }
  }
  /** A train-free radiance probe so the actual lights and coloured walls of a
   * station are present in the polished paint, steel and cab windows. */
  private captureEnvironment(index:number,d:number){
    const at=this.course.frame(d)
    const target=new T.WebGLCubeRenderTarget(256,{type:T.HalfFloatType})
    const camera=new T.CubeCamera(.2,94,target)
    camera.position.set(at.x,at.y+2.22,at.z)
    const objects=[...this.train.cars,...this.contacts,...(this.traffic?.cars??[])]
    const flags=objects.map(o=>o.visible)
    objects.forEach(o=>o.visible=false)
    // Zero power, not visibility. Removing a lamp changes the compiled
    // shader's light count and can force a synchronous driver compilation
    // in the very first reflection face as the train enters each station.
    const localLights=[this.bounce,this.fill,this.lamp,...(this.traffic?[this.traffic.light]:[])]
    const power=localLights.map(light=>light.intensity)
    for(const light of localLights)light.intensity=0
    const shadows=this.renderer.shadowMap.autoUpdate
    this.renderer.shadowMap.autoUpdate=false
    this.renderer.shadowMap.needsUpdate=true
    try{
      camera.update(this.renderer,this.scene)
      // Consecutive station probes have the same format and resolution.
      this.localEnv=this.pmrem!.fromCubemap(target.texture,this.localEnv)
      this.reflectionAt=index
    }finally{
      this.renderer.shadowMap.autoUpdate=shadows
      objects.forEach((o,i)=>o.visible=flags[i])
      localLights.forEach((light,i)=>light.intensity=power[i])
      target.dispose()
    }
  }
  render(now?:number){
    if(!this.loaded||this.closed)return
    const time=now??performance.now()
    if(prefs.quality==='auto'&&this.resolution.sample(time))this.resize()
    this.advance();this.locate()
    if(this.crossing){
      const transition=this.crossing
      transition.since??=time
      const t=(time-transition.since)/430
      if(t>=1||this.camera.position.distanceToSquared(transition.origin)>2.56)this.crossing=undefined
      else this.camera.position.lerp(transition.origin,1-smoothstep(0,1,t))
    }
    this.lights(true,now)
    if(!this.platform)this.traffic?.update(this.sim.position,this.sim.elapsed)
    this.film.render(this.scene,this.camera)

  }
  dispose(keepRenderer=false){
    if(this.closed)return
    this.closed=true;this.signal.abort()
    for(const b of this.track.values())b.dispose()
    for(const b of this.stations.values())b.dispose()
    this.track.clear();this.stations.clear()
    this.city.dispose();this.rivers.dispose();this.traffic?.dispose();this.train?.dispose();this.env?.dispose();this.pmrem?.dispose()
    this.direct.shadow.dispose();this.lamp.shadow.dispose()
    this.localEnv?.dispose();this.shadowPlane.dispose()
    this.kit.dispose();this.film.dispose()
    if(keepRenderer){
      this.renderer.setRenderTarget(null)
      this.renderer.renderLists.dispose()
      this.renderer.info.reset()
    }else{
      this.renderer.dispose()
      this.renderer.forceContextLoss()
    }
    this.scene.clear()
  }
}
