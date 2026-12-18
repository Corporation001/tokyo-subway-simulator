import * as T from 'three'
import {type Course} from '../course.ts'
import {clamp,position,segment,mix,type Vehicle} from '../lines.ts'
import {makeTrain,type Train} from '../train/index.ts'
import {gapAt,isTube} from './way.ts'
import type {PlatformLane} from '../platform.ts'

// Snapshot the opposite-direction service spacing once at boarding. Traffic
// proceeds on the same local simulation clock as the player, including pause
// and fast-forward. Only the nearest visible consist gets a 3D model.
type PathRun={at:number;v:number;target:number;dwell:number;calls:number[];id:string;elapsed:number}
export class Traffic {
  private c:Course
  private other:Train
  private trains:PathRun[]=[]
  private beam=new T.SpotLight(0xfff3d8,0,96,.42,.8,1.42)
  private previous=0
  private scene:T.Scene
  private trajectory?:PathRun
  private platform?:{lane:PlatformLane;run:PathRun;index:number}
  private disposed=false
  get cars(){return this.other.cars}
  get model(){return this.other}
  get light(){return this.beam}
  distance=Infinity
  constructor(scene:T.Scene,c:Course,start:number,vehicles:Vehicle[]=[],now=0){
    this.scene=scene;this.c=c
    const line=c.line
    const tt=vehicles.filter(v=>v.line===line.code&&v.dir!==c.dir&&v.from!==v.destinationIndex)
    for(const v of tt){
      const from=c.travelIndex(v.from),to=v.to===null?from:c.travelIndex(v.to)
      if(to>from||from===0||!c.stations[from]||!c.stations[to])continue
      const chainage=position(v,line,Math.min(16,Math.max(0,(Date.now()-now)*.001)))
      const stop=c.stations[from]
      const progress=v.to===null?0:(chainage-stop.stop.d)/(c.stations[to].stop.d-stop.stop.d)
      const s=mix(stop.d,c.stations[to].d,progress)
      const calls=v.stopIndices?.map(index=>c.travelIndex(index)).filter(i=>i<from).sort((a,b)=>b-a)??[]
      const target=calls[0]??from-1
      const speed=v.to===null?0:Math.min(c.line.max*.245,Math.sqrt(1.35*Math.max(0,s-c.stations[target].d)))
      this.trains.push({at:s,v:speed,target,dwell:v.to===null?11:0,calls,id:v.id,elapsed:0})
    }
    // A self-contained free run has its own counter service, including at
    // night when there are no trains on the real-world map.
    if(!this.trains.length){
      for(let s=Math.min(c.length,start+775);s<=c.length;s+=2550){
        const target=segment(c.stations,s,z=>z.d)
        this.trains.push({at:s,v:s===c.length?0:12,target,dwell:s===c.length?8:0,calls:[],id:'local'+s,elapsed:0})
      }
    }
    this.other=this.buildTrain()
    scene.add(this.beam,this.beam.target)
  }
  private buildTrain(){
    const line=this.c.line, reverse=this.c.stations.slice().reverse().map(s=>s.stop)
    const run={calls:reverse,type:'各駅停車',lowDetail:true}
    const train=makeTrain(line.code,reverse.at(-1)!.name,'34',line.stops,run)
    for(const car of train.cars){car.visible=false;this.scene.add(car)}
    return train
  }
  refreshIdentity(){
    this.other.dispose()
    this.other=this.buildTrain()
  }
  /** Keep any opposing consist already in view when the player boards. */
  resumeAt(d:number,lane?:PlatformLane){
    this.platform=undefined
    this.previous=0;this.trajectory=undefined
    this.trains=this.trains.filter(t=>t.at>d+550)
    if(!lane?.visible)return
    const at=d-lane.position,station=this.c.travelIndex(lane.index)
    const ahead=lane.current.service.stopIndices.map(i=>this.c.travelIndex(i)).filter(i=>i<station)
    const approaching=lane.seconds<0&&!lane.through
    const dwell=lane.speed===0?lane.departingIn:0
    const run={at,v:lane.speed,target:approaching?station:ahead[0]??station-1,dwell,calls:ahead,id:'platform',elapsed:0}
    this.trajectory=run;this.trains.unshift(run)
    this.platform={lane,run,index:station}
    const {type,stopIndices}=lane.current.service
    this.other.setService(lane.destination.name,'34',{type,calls:stopIndices.map(i=>lane.line.stops[i])})
  }
  laneAt(index:number){
    return this.platform?.index===index?this.platform.lane:undefined
  }
  screenDoors(index:number){
    return this.platform?.index===index?this.platform.lane.doors:0
  }
  alignAt(d:number,lane:PlatformLane){
    if(lane===this.platform?.lane)return
    const run=this.trajectory
    if(!run||Math.abs(run.at-d)>lane.half+240||!this.cars.some(o=>o.visible))return
    const st=this.c.travelIndex(lane.index)
    lane.align(d-run.at,run.dwell,run.at>d&&run.target<st)
  }
  private step(dt:number){
    const c=this.c
    for(const run of this.trains){
      if(this.platform?.run===run){
        const lane=this.platform.lane
        lane.step(dt)
        run.at=c.stations[this.platform.index].d-lane.position
        run.v=lane.speed
        run.dwell=lane.speed===0?lane.departingIn:0
        if(lane.position<c.halfTrain+c.stations[this.platform.index].half+2)continue
        run.target=lane.current.service.stopIndices.map(i=>c.travelIndex(i)).find(i=>i<this.platform!.index)??this.platform.index-1
        this.platform=undefined
      }
      if(run.target<0||run.dwell>0){
        run.dwell-=dt
        continue
      }
      const dist=run.at-c.stations[run.target].d
      const desired=Math.min(Math.sqrt(Math.max(0,dist)*1.47),c.suggested(run.at)/3.6)
      const a=clamp((desired-run.v)*2,-1.04,.82)
      run.v=Math.max(0,run.v+a*dt)
      run.at-=run.v*dt
      if(dist<.5){
        run.at=c.stations[run.target].d
        run.v=0;run.dwell=22
        run.target=run.calls.find(i=>i<run.target)??run.target-1
      }
    }
    this.trains=this.trains.filter(t=>t.target>=0||t.dwell>0)
  }
  update(d:number,elapsed:number){
    if(this.disposed)return
    const c=this.c
    let dt=Math.max(0,elapsed-this.previous)
    this.previous=elapsed
    while(dt>.0001){const chunk=Math.min(.2,dt);this.step(chunk);dt-=chunk}
    const cars=this.other.cars
    if(this.trajectory&&this.trajectory.at<d-c.halfTrain*2-45)this.trajectory=undefined
    if(!this.trajectory||!this.trains.includes(this.trajectory)){
      this.trajectory=this.trains.filter(t=>t.at>d-c.halfTrain*2-45).sort((a,b)=>Math.abs(a.at-d)-Math.abs(b.at-d))[0]
    }
    const run=this.trajectory
    this.beam.intensity=0;this.distance=Infinity
    if(!run||Math.abs(run.at-d)>480){
      for(const car of cars)car.visible=false
      return
    }
    const ortho=(p:number)=>c.place(p,gapAt(c,p))
    let seen=false
    for(let i=0;i<cars.length;i++){
      const car=cars[i],center=run.at-c.halfTrain+this.other.length*(i+.5)
      const station=c.nearest(center)
      const separate=c.tunnel(center)&&isTube(c,center)&&(station.layout==='stacked'||Math.abs(station.d-center)>station.half+3)
      car.visible=!separate&&center<d+355+c.halfTrain&&center>d-180
      if(!car.visible)continue
      seen=true
      const p=ortho(center),a=ortho(center-6),b=ortho(center+6)
      car.position.set(p.x,p.y,p.z)
      car.rotation.set(-p.pitch,Math.atan2(b.x-a.x,b.z-a.z),0,'YXZ')
    }
    if(!seen)return
    this.distance=Math.abs(run.at-d)
    const nearest=c.nearest(run.at)
    const side=nearest.side,door=this.platform?.run===run?this.platform.lane.doors:clamp(Math.min(run.dwell-1,21-run.dwell)/1.9,0,1)
    this.other.update(run.v*3.6,0,side<0?door:0,side>0?door:0,elapsed,nearest.stop.name,run.dwell>0,c.limit(run.at))
    if(cars[0].visible){
      const head=run.at-c.halfTrain
      const p=ortho(head-.4),q=ortho(head-35)
      this.beam.position.set(p.x,p.y+2.34,p.z)
      this.beam.target.position.set(q.x,q.y+.7,q.z)
      this.beam.intensity=c.tunnel(head)?96:5
    }
  }
  dispose(){
    this.disposed=true
    this.other.dispose();this.beam.removeFromParent();this.beam.target.removeFromParent()
  }
}
