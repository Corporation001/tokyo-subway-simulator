import { Group, Mesh, Vector3, type BufferGeometry, type Camera, type Vector2, type WebGLRenderer } from 'three'
import {finishNow} from '../preparation.ts'
import { getTrainSpec } from './fleet'
import { CoachMesh, clamp } from './geometry'
import { makeCoatings } from './coatings'
import { preparePrints, type StopLabel, type RunLabels } from './printing'
import { carSpace, roof, sidesAndDoors } from './shell'
import { passengerSpace } from './interior'
import { nose } from './nose'
import { cabPosition, driverCab, masterHandle, setMasterPosition, gripStops } from './cab'
import { equipment, pantograph } from './equipment'

export { getTrainSpec, type TrainSpec } from './fleet'
export { preloadTrainAds } from './printing'
export type { RunLabels, StopLabel } from './printing'

export interface Train {
  /** Independently positioned car centers, in consist order. Forward is -Z. */
  cars:Group[]
  length:number
  width:number
  height:number
  floor:number
  doors:number[]
  windows:ReturnType<typeof makeCoatings>['windows']
  /** Lead-car eye positions, looking in the direction of travel. */
  cab:Vector3
  passenger:Vector3
  /** Project the picked point on the handle at each detent, in camera coordinates. */
  gripStops:(camera:Camera,point:Vector2)=>number[]|undefined
  /** Select the visible passenger interior without moving any axle or parent transform. */
  setInteriorCar:(index:number)=>void
  warmPrints:(renderer:WebGLRenderer)=>void
  refreshLanguage:()=>void
  setService:(destination:string,number:string,labels:RunLabels)=>void
  update:(speedKmh:number,notch:number,leftDoor:number,rightDoor:number,timeSeconds:number,stationName:string,atStation?:boolean,lineSpeed?:number)=>void
  dispose:()=>void
}

/**
 * An articulated consist, with one detailed interior, shared intermediate
 * geometry and a correctly reversed trailing cab. Each array entry is an
 * independent local rail-level transform, ready to follow the sampled track.
 */
export function makeTrain(...args:Parameters<typeof assembleTrain>):Train {
  return finishNow(assembleTrain(...args))
}

// Loading a full consist can yield between the printed sheets, shared shell,
// end cars and detailed saloon. No partial model enters the scene.
export function* assembleTrain(code:string,destination:string,service:string,stops:readonly StopLabel[]=[],run?:RunLabels):Generator<number,Train> {
  const f=getTrainSpec(code)
  const prints=yield* preparePrints(f,destination,service,stops,run,code)
  yield .22
  // Rotate complete print slots by line and coach. Keep the choice stable
  // across camera changes and the ordinary / photo identity switch.
  const rotation:Record<string,number>={G:1,M:7,Mb:4,H:2,T:6,C:3,Y:4,Z:5,N:2,F:6,A:7,I:1,S:3,E:0}
  const firstCard=rotation[code]??0
  const materials=makeCoatings(f,prints.atlas,prints.display)
  yield .24
  const distant=run?.lowDetail===true
  const geometry=new Set<BufferGeometry>()
  const remember=(group:Group)=>{
    group.traverse(obj=>{
      if(obj instanceof Mesh){
        geometry.add(obj.geometry)
        obj.customDepthMaterial=materials.depth
      }
    })
    return group
  }
  type CarType='lead'|'coach'|'rear'
  function buildCoach(type:CarType,detailed=false) {
    const m=new CoachMesh(detailed,distant,type==='rear')
    const cab=type!=='coach'
    const g=carSpace(f,cab)
    sidesAndDoors(m,f,g,cab,type==='rear')
    roof(m,f,g)
    passengerSpace(m,f,g,cab)
    equipment(m,f,g,cab)
    if(cab){
      nose(m,f,g,type==='rear')
      if(detailed&&type==='lead')driverCab(m,f,g)
      else driverCab(m,f,g,true)
    }
    const model=remember(m.build(materials.coatings,type+' / '+f.series+(detailed?' / saloon':'')))
    if(type==='rear')model.rotation.y=Math.PI
    return model
  }

  const cars:Group[]=[]
  const base:Group[]=[]
  const saloons=new Map<CarType,Group>()
  const middle=buildCoach('coach')
  yield .34
  const role=(index:number):CarType=>index===0?'lead':index===f.count-1?'rear':'coach'
  let lever:Group|undefined
  let selected=-1
  let disposed=false
  let collector:Group|undefined
  let lastTime:number|undefined
  let lastSpeed=0
  if(f.wire){
    const p=new CoachMesh(false)
    pantograph(p,f)
    collector=remember(p.build(materials.coatings,'current collector'))
  }
  for(let i=0;i<f.count;i++){
    const anchor=new Group()
    anchor.name=f.series+' / '+(i+1)
    const model=role(i)==='coach'?remember(middle.clone()):buildCoach(role(i))
    base.push(model)
    anchor.add(model)
    if(collector&&i%3===1&&i<f.count-1)anchor.add(collector.clone())
    cars.push(anchor)
    if(i===0||i===f.count-1)yield i===0?.46:.55
  }
  function setInteriorCar(index:number) {
    if(distant||disposed||!Number.isFinite(index))return
    index=clamp(Math.trunc(index),0,cars.length-1)
    if(index===selected)return
    const type=role(index)
    let saloon=saloons.get(type)
    if(!saloon){
      saloon=buildCoach(type,true)
      if(type==='lead'){
        const leverMesh=new CoachMesh()
        masterHandle(leverMesh)
        lever=remember(leverMesh.build(materials.coatings,'master controller'))
        setMasterPosition(lever,f,0)
        saloon.add(lever)
      }
      saloons.set(type,saloon)
    }
    if(selected>=0) {
      cars[selected].remove(saloons.get(role(selected))!)
      cars[selected].add(base[selected])
    }
    cars[index].remove(base[index])
    cars[index].add(saloon)
    prints.setCar(index)
    materials.motion.w=(firstCard+index)%8
    selected=index
  }
  setInteriorCar(0)
  return {
    cars, length:f.length,width:f.width,height:f.height,floor:f.floor,doors:f.doors,windows:materials.windows,
    // Standing at the last vestibule, just inside the doorway,
    // keeps the near straps and hanging cards at the scale of the real car.
    cab:cabPosition(f),passenger:new Vector3(-.038,f.floor+1.48,f.doors.at(-1)!+.055),
    gripStops:(camera,point)=>lever&&gripStops(lever,f,camera,point),
    setInteriorCar,
    refreshLanguage:prints.refreshLanguage,
    setService:prints.setService,
    update(speed,notch,left,right,time,next,atStation,lineSpeed){
      const l=clamp(left),r=clamp(right)
      materials.doors.set(l,r)
      const dt=clamp(time-(lastTime??time),0,.25)
      materials.bays.w=(materials.bays.w+speed*dt/3.6)%240
      const wind=dt>.0001?clamp((speed-lastSpeed)/(3.6*dt),-1.5,1.1):0
      materials.motion.x=time%3600
      materials.motion.y+=(wind*.084-materials.motion.y)*(1-Math.exp(-dt*3.9))
      materials.motion.z=clamp(speed/68)*.015
      lastSpeed=speed
      lastTime=time
      const detent=Math.round(notch)
      if(lever)setMasterPosition(lever,f,detent)
      if(!distant)prints.update(speed,detent,l,r,next,atStation,Math.round(lineSpeed??0))
    },
    warmPrints(renderer){renderer.initTexture(prints.atlas)},
    dispose(){
      if(disposed)return
      disposed=true
      for(const car of cars)car.removeFromParent()
      for(const buffer of geometry)buffer.dispose()
      geometry.clear()
      saloons.clear()
      base.length=0
      materials.dispose()
    }
  }
}
