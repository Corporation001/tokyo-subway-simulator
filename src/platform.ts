import {terminal,type Dir,type Journey,type Line} from './lines.ts'
import type {Course,Platform} from './course.ts'
import {departures,stationRun,type Service} from './services.ts'
import {smooth,type EventName,type Simulation} from './simulation.ts'

export type Boarding={car:number;door:number;walk?:boolean;dwell?:number}
export type PlatformTimings={near?:PlatformLane;far?:PlatformLane}
export type StartOptions={boarding?:Boarding;turnback?:Boarding;clock?:number;timings?:PlatformTimings}
export function turnbackDoor(s:Simulation,door:Boarding):Boarding{
  const train=s.course.line.train
  return {car:train.count-1-door.car,door:train.doors.length-1-door.door}
}
export type Call={service:Service;pass:boolean}
export type PlatformPhase='waiting'|'approach'|'passing'|'arrived'|'opening'|'open'|'closing'|'closed'|'leaving'

// Use the same directional stopping patterns as free play. A service that
// crosses this station but skips it must never be offered as a departure.
export function platformCalls(line:Line,i:number,dir:Dir):Call[]{
  const [local,...express]=departures(line,i,dir)
  if(!local)return []
  const fast:Call[]=express.map(service=>({service,pass:false}))
  for(let prev=i-dir;line.stops[prev];prev-=dir){
    for(const service of departures(line,prev,dir).slice(1)){
      if((service.stopIndices[1]-i)*dir>0&&!fast.some(c=>c.service.id===service.id))
        fast.push({service,pass:true})
    }
  }
  const stop={service:local,pass:false}
  return fast.length?fast.flatMap(call=>[stop,call]):[stop]
}

const unlock=.65,opened=unlock+2.1,close=19,lock=close+3.6,depart=lock+.9
const cues:[number,EventName][]=[[0,'arrival'],[unlock,'unlock'],[opened,'opened'],[close,'close'],[lock,'lock'],[depart,'depart']]
const speedAt=(t:number,a:number,v:number)=>Math.min(t*a,v)
const distance=(t:number,a:number,v:number)=>speedAt(t,a,v)*(t-Math.min(t,v/a)*.5)
function travelTime(d:number,a:number,v:number){
  return d<v*v/(2*a)?Math.sqrt(2*d/a):d/v+v/(2*a)
}

/** One successive train at a time on this track. The local reference is the
 * platform centre at t=0 (stop or pass). Kinematics are continuous across
 * dwell, acceleration and cruise, including after a user-initiated time jump. */
export class PlatformLane {
  readonly calls:Call[]
  readonly dir:Dir
  readonly line:Line
  readonly index:number
  readonly half:number
  private ordinal=0
  private speedLimit:number
  private power:number
  private brake:number
  private extent:number
  private time:number
  constructor(course:Course,st:Platform,dir:Dir,id:string,alighting:boolean,delay=0){
    this.dir=dir;this.line=course.line;this.index=st.i;this.half=course.halfTrain
    this.speedLimit=Math.min(this.line.max,course.limit(st.d),90)/3.6
    this.power=Math.min(this.line.accel/3.6,.94)
    this.brake=Math.min(this.line.brake/3.6,.81)
    this.extent=this.half+245
    this.calls=platformCalls(this.line,st.i,dir)
    if(!this.calls.length)throw Error('No departures in this direction')
    const selected=this.calls.findIndex(c=>c.service.id===id&&!c.pass)
    const pass=this.calls.findIndex(c=>c.pass)
    this.ordinal=!alighting&&pass>=0&&id==='local'?pass:Math.max(0,selected)
    this.time=(alighting?close-7:this.preview)-delay
  }
  get current(){return this.calls[this.ordinal%this.calls.length]}
  get next(){return this.calls[(this.ordinal+1)%this.calls.length]}
  get serial(){return this.ordinal}
  get seconds(){return this.time}
  get through(){return this.current.pass}
  get destination(){return this.line.stops[this.current.service.stopIndices.at(-1)!]}
  get dwell(){return Math.max(0,close-this.time)}
  get departingIn(){return Math.max(0,depart-this.time)}
  get speed(){
    if(this.through)return this.speedLimit
    return this.time<0?speedAt(-this.time,this.brake,this.speedLimit):
      speedAt(Math.max(0,this.time-depart),this.power,this.speedLimit)
  }
  get acceleration(){
    if(this.through||this.speed>=this.speedLimit)return 0
    return this.time<0?-this.brake:this.time>depart?this.power:0
  }
  get position(){
    if(this.through)return this.speedLimit*this.time
    return this.time<0?-distance(-this.time,this.brake,this.speedLimit):
      distance(Math.max(0,this.time-depart),this.power,this.speedLimit)
  }
  get doors(){
    if(this.through||this.time<unlock||this.time>=lock)return 0
    if(this.time<opened)return smooth((this.time-unlock-.15)/1.82)
    return 1-smooth((this.time-close-1.48)/1.9)
  }
  get horn(){
    const front=this.position+this.half
    return this.through&&front>=-this.half-31&&front< -this.half-31+this.speedLimit*.72
  }
  get phase():PlatformPhase{
    const t=this.time
    if(t< -this.inbound(this.current))return 'waiting'
    if(this.through)return this.position< -this.half*2?'approach':this.position<this.half*2?'passing':'leaving'
    return t<0?'approach':t<unlock?'arrived':t<opened?'opening':t<close?'open':t<lock?'closing':t<depart?'closed':'leaving'
  }
  get visible(){return this.phase!=='waiting'}
  get boardable(){return this.phase==='open'}
  get plan(){return stationRun(this.line,this.index,this.dir,this.through?'local':this.current.service.id)}
  // Match an opposite service that was already visible through the windows.
  // Positive distance is past the stop, in this train's own travel direction.
  align(d:number,dwell:number,skips:boolean){
    const pass=this.calls.findIndex(v=>v.pass)
    this.ordinal=skips&&pass>=0?pass:0
    if(this.through)this.time=d/this.speedLimit
    else if(dwell>0)this.time=Math.max(0,depart-dwell)
    else if(d<0)this.time=-travelTime(-d,this.brake,this.speedLimit)
    else this.time=depart+travelTime(d,this.power,this.speedLimit)
  }
  private inbound(call:Call){return call.pass?this.extent/this.speedLimit:travelTime(this.extent,this.brake,this.speedLimit)}
  private get outbound(){return this.through?this.extent/this.speedLimit:depart+travelTime(this.extent,this.power,this.speedLimit)}
  private get preview(){return this.through?-(this.half*2+77)/this.speedLimit:-Math.sqrt(2*(this.half+45)/this.brake)}
  get nextIn(){return this.outbound-this.time+12+this.inbound(this.next)}
  get skipSeconds(){
    if(this.time<this.preview-1)return this.preview-this.time
    if(!this.through&&this.time< -3)return -1.45-this.time
    if(this.through&&this.time< -(this.half*2+45)/this.speedLimit)return 0
    if(this.phase==='passing'||this.phase==='opening'||this.phase==='arrived'||this.through&&this.time<0)return 0
    return this.nextIn+(this.next.pass?-(this.half*2+77)/this.speedLimit:-Math.sqrt(2*(this.half+45)/this.brake))
  }
  step(dt:number,emit?:(name:EventName)=>void){
    if(!Number.isFinite(dt)||dt<=0)return
    let end=this.time+dt
    while(true){
      if(!this.through&&emit){
        for(const [time,cue] of cues)if(this.time<time&&time<=end){
          this.time=time
          emit(cue)
        }
      }
      if(end<this.outbound)break
      end-=this.outbound
      this.ordinal++
      this.time=-12-this.inbound(this.current)
      end+=this.time
    }
    this.time=end
  }
}

export function outboundPlan(plan:Journey,st:Platform){
  const dir=plan.line.stops[st.i+plan.dir]?plan.dir:plan.dir===1?-1:1
  return stationRun(plan.line,st.i,dir,plan.service?.id??
    departures(plan.line,st.i,dir).find(v=>v.type===plan.train?.type)?.id)
}

export class PlatformTraffic {
  readonly near:PlatformLane
  readonly far?:PlatformLane
  readonly island:boolean
  elapsed=0
  selected:Dir=1
  onEvent?:(event:EventName,track:Dir)=>void
  constructor(c:Course,st:Platform,plan:Journey,alighting=false,timings?:PlatformTimings){
    this.near=timings?.near??new PlatformLane(c,st,c.dir,plan.service?.id??'local',alighting)
    if(st.layout!=='stacked'&&terminal(c.line,c.dir===1?-1:1)!==st.i)
      this.far=timings?.far??new PlatformLane(c,st,c.dir===1?-1:1,'local',false,alighting?28:17)
    this.island=!!this.far&&st.side>0
  }
  get current(){return this.selected===-1&&this.far?this.far:this.near}
  step(dt:number){
    if(!Number.isFinite(dt)||dt<=0)return
    this.elapsed+=dt
    this.near.step(dt,name=>this.onEvent?.(name,1))
    this.far?.step(dt,name=>this.onEvent?.(name,-1))
  }
  skip(){
    const dt=this.current.skipSeconds
    if(dt<=0)return false
    // Seek silently. Never replay a burst of stale door or horn events.
    this.elapsed+=dt
    this.near.step(dt)
    this.far?.step(dt)
    return true
  }
}
