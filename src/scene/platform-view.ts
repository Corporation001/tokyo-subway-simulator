import type {Mesh,PerspectiveCamera} from 'three'
import type {PlatformSound,PlatformTrainSound} from '../audio.ts'
import type {Course,Platform} from '../course.ts'
import {clamp,type Dir,type Journey} from '../lines.ts'
import {PlatformTraffic,type Boarding,type PlatformLane,type PlatformTimings} from '../platform.ts'
import {doorPosition,PlatformWalker} from '../walking.ts'
import type {Train} from '../train/index.ts'
import type {Station} from './station.ts'
import type {Traffic} from './traffic.ts'
import {gapAt} from './way.ts'

/** Station coordinates stay fixed even after the former train has left.
 * Both formations run on the rendered tracks of this one station. */
export class PlatformView {
  readonly course:Course
  readonly st:Platform
  readonly timetable:PlatformTraffic
  readonly gap:number
  walker!:PlatformWalker
  private station!:Station
  private start?:Boarding
  private aspect=1.6
  private nearSerial=-1
  private farSerial=-1
  otherNumber?:string
  facing=0
  pitch=-.055
  constructor(c:Course,st:Platform,plan:Journey,alighting?:Boarding,timings?:PlatformTimings){
    this.course=c;this.st=st;this.start=alighting
    this.gap=gapAt(c,st.d)
    this.timetable=new PlatformTraffic(c,st,plan,!!alighting,timings)
  }
  attach(station:Station,aspect:number){
    if(this.station===station)return
    this.station=station;this.nearSerial=this.farSerial=-1
    this.aspect=aspect
    this.walker=new PlatformWalker(this.st,this.course.line.train,this.gap,station.fixtures!,this.timetable)
    const {car,door,walk}=this.start??{car:Math.ceil(this.course.line.train.count*.5)-1,door:this.course.line.train.doors.length-1}
    const d=doorPosition(this.course.line.train,car,door)
    this.walker.place(d,1,walk)
    if(!walk)this.lookAtTrack(!!this.start)
  }
  lookAtTrack(departing=false){
    const {selected,current}=this.timetable
    const side=this.st.side*selected
    // A narrow viewport needs a more oblique view of the approaching
    // headlights. Once stopped, face the door instead of the tunnel.
    const narrow=this.aspect<.85
    const angle=departing?(narrow?1.33:.81):
      current.through?(narrow?2.87:2.54):
      Math.abs(current.position)<4?Math.PI/2:narrow?1.94:2.33
    this.facing=Math.atan2(-side*Math.sin(angle),selected*Math.cos(angle))
    this.pitch=-.067
  }
  cross(){
    if(!this.timetable.island)return
    this.walker.place(this.walker.d,this.timetable.selected===1?-1:1)
    this.lookAtTrack(this.timetable.current.boardable)
  }
  sit(){
    if(!this.walker.sit())return
    if(this.walker.seat){this.facing=-this.st.side*Math.PI*.5;this.pitch=-.02}
    else this.lookAtTrack()
  }
  look(dx:number,dy:number){
    this.facing-=dx*.00435
    this.pitch=clamp(this.pitch+dy*.0038,-1.19,1.17)
  }
  walk(forward:number,across:number){
    const cs=Math.cos(this.facing),sn=Math.sin(this.facing)
    return this.walker.move(cs*forward-sn*across,sn*forward+cs*across)
  }
  sound():PlatformSound{
    const {near,far,elapsed}=this.timetable
    const trains:PlatformTrainSound[]=[]
    const add=(lane:PlatformLane,dir:Dir)=>{
      if(!lane.visible)return
      trains.push({dir,center:lane.position*dir,track:dir===1?0:this.gap,half:lane.half,
        speed:lane.speed,acceleration:lane.acceleration,doors:lane.doors,through:lane.through,horn:lane.horn})
    }
    add(near,1)
    if(far)add(far,-1)
    return {at:elapsed,ear:this.walker.d,facing:this.facing,lateral:this.walker.x,
      tunnel:this.course.tunnel(this.st.d),trains}
  }
  private service(train:Train,lane:PlatformLane){
    const {type,stopIndices}=lane.current.service
    this.station.labels.setService({type,destination:lane.destination,pass:lane.through},lane===this.timetable.far)
    train.setService(lane.destination.name,lane===this.timetable.far?'34':'21S',
      {type,calls:stopIndices.map(i=>lane.line.stops[i])})
  }
  private place(train:Train,lane:PlatformLane,dir:Dir,contacts?:Mesh[]){
    const c=this.course,time=this.timetable.elapsed,visible=lane.visible,centre=this.st.d+dir*lane.position
    for(let i=0;i<train.cars.length;i++){
      const car=train.cars[i],shadow=contacts?.[i]
      car.visible=visible
      if(shadow)shadow.visible=visible
      if(!visible)continue
      const d=centre+dir*(c.halfTrain-c.lengthOfCar*(i+.5))
      const p=c.coach(d)
      if(dir===-1){
        const half=c.lengthOfCar*.348
        const a=c.place(d-half,gapAt(c,d-half)),b=c.place(d+half,gapAt(c,d+half))
        p.x=(a.x+b.x)*.5;p.z=(a.z+b.z)*.5
        p.yaw=Math.atan2(b.x-a.x,b.z-a.z);p.pitch=-p.pitch
      }
      const roll=clamp(c.curvature(d)*lane.speed**2*.014,-.036,.036)
      car.position.set(p.x,p.y,p.z)
      car.rotation.set(p.pitch,p.yaw,-roll*dir,'YXZ')
      if(shadow){
        shadow.position.copy(car.position);shadow.position.y+=.034
        shadow.rotation.set(p.pitch-Math.PI*.5,p.yaw,0,'YXZ')
      }
    }
    if(!visible)return
    const open=lane.doors
    train.update(lane.speed*3.6,lane.acceleration>0?4:lane.acceleration<0?-5:0,
      this.st.side<0?open:0,this.st.side>0?open:0,time,this.st.stop.name,lane.speed===0,c.limit(centre))
  }
  render(camera:PerspectiveCamera,zoom:number,train:Train,contacts:Mesh[],other?:Traffic){
    this.aspect=camera.aspect
    const {st,course:c,timetable:tt,walker:w}=this
    const {near,far}=tt
    if(near.serial!==this.nearSerial){
      this.nearSerial=near.serial
      this.service(train,near)
    }
    this.place(train,near,1,contacts)
    if(other){
      const beam=other.light
      beam.intensity=0
      if(far){
        // The opposite train can still be outside the visible approach.
        // Leave the first frame for the side that the player just stepped off.
        if(this.farSerial!==far.serial&&(far.visible||tt.elapsed>.3)){
          this.farSerial=far.serial
          this.service(other.model,far)
        }
        this.place(other.model,far,-1)
        if(far.visible){
          const head=st.d-far.position-c.halfTrain
          const p=c.place(head-.45,gapAt(c,head-.45)),q=c.place(head-31,gapAt(c,head-31))
          beam.position.set(p.x,p.y+2.34,p.z);beam.target.position.set(q.x,q.y+.95,q.z)
          beam.intensity=c.tunnel(head)?111:8
        }
      }else for(const car of other.cars)car.visible=false
    }
    const d=st.d+w.d
    const p=c.place(d,w.x,w.spec.floor-.026+(w.seat?1.175:1.56))
    camera.position.set(p.x,p.y,p.z)
    camera.rotation.set(this.pitch,p.yaw-this.facing,0,'YXZ')
    camera.fov=clamp(65+zoom+Math.max(0,1.28-camera.aspect)*16,26,92)
    camera.updateProjectionMatrix()
    return d
  }
}
