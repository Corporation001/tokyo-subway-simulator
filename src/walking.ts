import {clamp,type Dir} from './lines.ts'
import type {Platform} from './course.ts'
import type {TrainSpec} from './train/fleet.ts'
import type {Boarding,PlatformTraffic} from './platform.ts'

export type Fixture={kind:'post'|'bench'|'stairs'|'machine'|'map';d:number;x:number;depth:number;width:number;round?:boolean}
type Point={d:number;x:number}

// Each bay lies between two successive pillar rows. Keep the number of
// fittings, but never put a seated eye inside a sign or the stair entrance.
export function furnitureBays(count:number){
  type Kind='bench'|'machine'|'map'
  const result=Array<Kind|undefined>(count*2-1).fill(undefined)
  const free=result.map((_,i)=>i).filter(i=>i<count-2||i>count)
  for(const [kind,every,first] of [['bench',3,1],['map',4,2],['machine',5,0]] as const){
    for(let i=first;i<result.length;i+=every){
      if(i===count-1||i===count)continue
      const slot=free.reduce((best,n)=>Math.abs(n-i)<Math.abs(best-i)?n:best)
      result[slot]=kind
      free.splice(free.indexOf(slot),1)
    }
  }
  return result
}
export const doorPosition=(train:TrainSpec,car:number,door:number,track:Dir=1)=>
  track*((train.count*.5-car-.5)*train.length-train.doors[door])

export function closestDoor(train:TrainSpec,d:number,track:Dir=1){
  const car=clamp(Math.floor(train.count/2-track*d/train.length),0,train.count-1)
  let best=Infinity,door=0
  for(let i=0;i<train.doors.length;i++){
    const distance=Math.abs(doorPosition(train,car,i,track)-d)
    if(distance<best){best=distance;door=i}
  }
  return {car,door,distance:best}
}

// A standing passenger can move along the centre aisle, crossing the bench
// line only in a vestibule. Keep both end cabs outside the passenger area.
export function cabinStep(spec:TrainSpec,car:number,p:Point,along:number,across:number,open:Dir|0){
  const half=spec.length*.5
  const first=car===0?2.83:.69,last=car===spec.count-1?2.83:.69
  const gap=(d:number)=>spec.doors.findIndex(z=>Math.abs(d+z)<spec.doorWidth*.5-.155)
  const d=clamp(p.d+along,-half+last,half-first)
  const aisle=spec.width*.5-.84
  if(gap(d)>=0||Math.abs(p.x)<=aisle+.001)p.d=d
  const door=gap(p.d)
  const out=spec.width*.5
  const limit=door<0?aisle:out-.25
  p.x=clamp(p.x+across,door>=0&&open===-1?-out:-limit,door>=0&&open===1?out:limit)
  if(door>=0&&open&&p.x*open>=out-.001)return {car,door,walk:true}
}

export function blocked(x:number,d:number,b:Fixture){
  const dx=Math.abs(x-b.x),dz=Math.abs(d-b.d)
  if(dx>=b.width+.235||dz>=b.depth+.235)return false
  return !b.round||dx*dx+dz*dz<(b.width+.235)**2
}

export class PlatformWalker {
  readonly st:Platform
  readonly gap:number
  readonly spec:TrainSpec
  readonly fixtures:Fixture[]
  readonly traffic:PlatformTraffic
  readonly min:number
  readonly max:number
  x=0
  d=0
  seat?:Fixture
  private standing?:Point
  constructor(st:Platform,spec:TrainSpec,gap:number,fixtures:Fixture[],traffic:PlatformTraffic){
    this.st=st;this.gap=gap;this.fixtures=fixtures;this.traffic=traffic;this.spec=spec
    const rail=st.edge+.53
    this.min=st.side===1?rail:-st.edge-clamp(st.width||5.3,4.1,7.7)+.73
    this.max=st.side===1?gap-rail:-rail
  }
  get edge(){return this.traffic.selected===1?this.st.side*this.st.edge:this.gap-this.st.edge}
  get nearby(){
    let best:Fixture|undefined,distance=Infinity
    for(const b of this.fixtures){
      if(!['bench','stairs','map'].includes(b.kind))continue
      const dx=Math.max(0,Math.abs(b.x-this.x)-b.width),dz=Math.max(0,Math.abs(b.d-this.d)-b.depth)
      const n=dx*dx+dz*dz
      if(n<distance&&n<(b.kind==='bench'?1.44:3.61)){best=b;distance=n}
    }
    return best
  }
  get boarding():Boarding|undefined{
    if(!this.traffic.current.boardable)return
    const {car,door}=closestDoor(this.spec,this.d,this.traffic.selected)
    return {car,door,dwell:this.traffic.current.dwell}
  }
  place(d:number,track:Dir=1,walk=false){
    this.seat=undefined
    this.traffic.selected=track===-1&&this.traffic.island?-1:1
    this.d=clamp(d,-this.st.half+.97,this.st.half-.97)
    this.x=this.edge+this.traffic.selected*this.st.side*(walk?.55:1.32)
  }
  sit(){
    if(this.seat&&this.standing){
      this.d=this.standing.d;this.x=this.standing.x;this.seat=undefined
      return true
    }
    const b=this.nearby
    if(b?.kind!=='bench'||this.fixtures.some(o=>o!==b&&blocked(b.x,b.d,o)))return false
    this.standing={x:this.x,d:this.d}
    this.seat=b;this.d=b.d;this.x=b.x
    return true
  }
  move(along:number,across:number):Boarding|undefined{
    if(this.seat)return
    const count=Math.ceil(Math.hypot(along,across)/.08)
    const edge=this.st.half-.92
    for(let i=0;i<count;i++){
      const d=clamp(this.d+along/count,-edge,edge)
      if(!this.fixtures.some(b=>blocked(this.x,d,b)))this.d=d
      const x=this.x+across/count
      if(this.fixtures.some(b=>blocked(x,this.d,b)))continue
      this.x=clamp(x,this.min,this.max)
      if(this.traffic.island&&Math.abs(this.x-this.gap/2)>.22)this.traffic.selected=this.x>this.gap/2?-1:1
      if(x===this.x||!this.traffic.current.boardable)continue
      const side=this.st.side*this.traffic.selected
      if(across*side>=0)continue
      const {distance}=closestDoor(this.spec,this.d,this.traffic.selected)
      if(distance<this.spec.doorWidth*.5-.155)return {...this.boarding!,walk:true}
    }
  }
}
