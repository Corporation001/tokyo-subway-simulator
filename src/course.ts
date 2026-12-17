import {clamp, mix, segment, type Dir, type Line, type Point, type Stop} from './lines.ts'

export interface TrackStop {
  d:number;i:number;side:Dir;src:number;span?:number;width?:number;level?:string
  layout?:'side'|'island'|'stacked'|'twin';platform?:string
  ground?:number;railZ?:number;platformDepth?:number;elevationSource?:'toei'|'shared'|'published'|'model'
}
export type Platform = TrackStop & {stop:Stop; index:number; half:number; outside:boolean; edge:number}
export type Track = {path:Point[];stops:TrackStop[];zones:[distance:number,tunnel:0|1,kmh:number][];profile:[d:number,altitude:number,half:number][];water?:[number,number][]}
export type Tracks = Record<string,[Track,Track]>
export type Frame = {x:number;y:number;z:number;dx:number;dz:number;yaw:number;pitch:number}
export type Profile = {tunnel:boolean;limit:number;curve:number;grade:number}
const STEP=2
const margin=500

const range=(arr:{d:number}[],d:number)=>segment(arr,d,s=>s.d)
function mixAngle(a:number,b:number,t:number){return a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*t}

/** Smooth the changes of grade into the level stretches in stations.
 * Heights are based on the GSI surface, public depths and estimates.
 * They are not as-built rail survey elevations. */
export function elevation(profile:Track['profile'],d:number){
  const i=segment(profile,d,p=>p[0])
  const [a,y,r]=profile[i],[b,z,s]=profile[i+1]
  const length=b-a-s-r, ease=Math.min(70,length*.145)
  const x=clamp(d-a-r,0,length)
  const run=x<ease?x*x/(2*ease):x>length-ease?length-ease-(length-x)**2/(2*ease):x-ease/2
  return mix(y,z,run/(length-ease))
}
/** Physical metres along the chosen directional track. East +X, north -Z. */
export class Course {
  line:Line
  dir:Dir
  stations:Platform[]
  track:Track
  length:number
  halfTrain:number
  lengthOfCar:number
  private x:Float64Array
  private z:Float64Array
  private y:Float32Array
  private heading:Float64Array
  private curves:Float32Array
  private speed:Float32Array
  private advisory:Float32Array
  private throughAdvisory?:Float32Array
  private tunnels:Uint8Array
  constructor(line:Line,dir:Dir,tracks:Tracks) {
    this.line=line;this.dir=dir
    const data=this.track=tracks[line.code][dir>0?0:1]
    this.length=data.stops.at(-1)!.d
    this.halfTrain=line.train.count*line.train.length/2
    this.lengthOfCar=line.train.length
    const n=Math.ceil((this.length+2*margin)/STEP)+1
    const X=this.x=new Float64Array(n),Z=this.z=new Float64Array(n)
    const H=this.heading=new Float64Array(n),Y=this.y=new Float32Array(n)
    const C=this.curves=new Float32Array(n),V=this.speed=new Float32Array(n)
    const T=this.tunnels=new Uint8Array(n)
    const signs=this.advisory=new Float32Array(n)
    const raw=new Float64Array(n)
    let j=0,q=0
    for(let i=0;i<n;i++){
      const d=i*STEP-margin
      while(j+2<data.path.length && data.path[j+1][2]<d)j++
      while(q+1<data.zones.length && data.zones[q+1][0]<=d)q++
      const a=data.path[j],b=data.path[j+1],f=(d-a[2])/(b[2]-a[2])
      X[i]=mix(a[0],b[0],f); Z[i]=mix(a[1],b[1],f)
      V[i]=Math.min(line.max,data.zones[q][2]||line.max)
      T[i]=data.zones[q][1]
      Y[i]=elevation(data.profile,d)
    }
    const xs=X.slice(),zs=Z.slice()
    // Flatten cartographic vertices into a continuous tangent. Smoothing is
    // stronger inside a platform, preventing a sharp kink across a 20 m car.
    for(let i=0;i<n;i++){
      let x=0,z=0,w=0
      for(let h=-17;h<=17;h++){
        const p=clamp(i+h,0,n-1),a=Math.exp(-h*h/61)
        x+=xs[p]*a;z+=zs[p]*a;w+=a
      }
      X[i]=x/w; Z[i]=z/w
    }
    for(let i=0;i<n;i++){
      const a=Math.max(i-3,0),b=Math.min(n-1,i+3)
      raw[i]=Math.atan2(X[a]-X[b],Z[a]-Z[b])
      H[i]=i>0?mixAngle(H[i-1],raw[i],1):raw[i]
    }
    let guide=line.max
    for(let i=n-1;i>=0;i--){
      const a=Math.max(0,i-7),b=Math.min(n-1,i+7)
      C[i]=(H[b]-H[a])/((b-a)*STEP)
      const curveV=Math.max(28,Math.sqrt(1.02/Math.max(.0001,Math.abs(C[i])))*3.6)
      const upper=Math.min(V[i]-.8,curveV)
      guide=Math.min(Math.sqrt((guide/3.6)**2+1.18*STEP)*3.6,upper)
      signs[i]=guide
    }
    this.stations=data.stops.map((s,index)=>{
      const half=clamp((s.span||0)/2,this.halfTrain+5,this.halfTrain+16)
      return {...s,stop:line.stops[s.i],half,index,outside:!this.tunnel(s.d),edge:this.platformEdge(s,half)}
    })
  }
  /** The wheelsets follow the track. A long rigid coach joins the two
   * bogie pivots on a chord and overhangs the outside of bends at each end. */
  coach(d:number):Frame{
    const span=this.lengthOfCar*.348
    const a=this.frame(d-span),b=this.frame(d+span)
    const dx=b.x-a.x,dz=b.z-a.z,n=Math.hypot(dx,dz)||1
    return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2,
      dx:dx/n,dz:dz/n,yaw:Math.atan2(-dx,-dz),pitch:Math.atan2(b.y-a.y,n)}
  }
  /** Lateral extent of the coach at the longitudinal coordinate z in that
   * coach's local frame. Used for clearance and retractable boarding plates. */
  bodyEdge(centre:number,z:number,side:Dir,body=this.coach(centre)){
    const p=this.frame(centre-z)
    const x=body.x-body.dx*z-body.dz*side*this.line.train.width*.5
    const y=body.z-body.dz*z+body.dx*side*this.line.train.width*.5
    return side*((x-p.x)*(-p.dz)+(y-p.z)*p.dx)
  }
  private platformEdge(st:TrackStop,half:number){
    const car=this.line.train,extent=car.length*.5
    let swept=car.width*.5+.028
    // Sample moving and stopped cars. Use a small additional allowance for
    // suspension movement, track tessellation and the curved screen-door sill.
    for(let centre=st.d-half-extent;centre<=st.d+half+extent;centre+=1){
      const p=this.coach(centre)
      for(let z=-extent;z<=extent+.01;z+=1){
        if(Math.abs(centre-z-st.d)>half+.5)continue
        swept=Math.max(swept,this.bodyEdge(centre,z,st.side,p))
      }
    }
    return swept+.06
  }
  travelIndex(i:number){return this.dir===1?i:this.stations.length-1-i}
  needsExterior(start:number,end:number){
    // Include both ends of the formation, overshoot recovery, the visible
    // track batches and the portal/skyline lead-in. Zones follow travel order.
    const margin=this.halfTrain+700
    return this.track.zones.some(([d,under],i,zones)=>!under&&d<=end+margin&&
      (zones[i+1]?.[0]??Infinity)>=start-margin)
  }
  before(d:number){return this.stations[range(this.stations,d)]}
  nearest(d:number){const first=this.before(d),second=this.stations[first.index+1]; return d-first.d<second.d-d?first:second}
  surfaceLevel(d:number){
    const a=this.before(d),b=this.stations[a.index+1]
    return mix(a.ground??0,b.ground??0,clamp((d-a.d)/(b.d-a.d),0,1))
  }
  /** Route distance for the generalised map. */
  chainage(d:number){
    const a=this.before(d),b=this.stations[a.index+1]
    return mix(a.stop.d,b.stop.d,clamp((d-a.d)/(b.d-a.d),0,1))
  }
  private ix(d:number){return clamp(Math.round((d+margin)/STEP),1,this.x.length-2)}
  limit(d:number){return this.speed[this.ix(d)]}
  tunnel(d:number){return !!this.tunnels[this.ix(d)]}
  suggested(d:number,through=false){
    const table=through?(this.throughAdvisory??=this.throughSpeeds()):this.advisory
    return table[this.ix(d)]
  }
  private throughSpeeds(){
    // On a non-stop leg a second bend may be under the leading car before
    // the last car clears the first. Use the lowest advisory along the train.
    // A rolling minimum keeps setup linear and each simulation step constant.
    const guide=this.advisory,n=guide.length,radius=Math.ceil(this.halfTrain/STEP)
    const result=new Float32Array(n),queue=new Int32Array(n)
    let first=0,end=0,ahead=0
    for(let i=0;i<n;i++){
      while(ahead<n&&ahead<=i+radius){
        while(end>first&&guide[queue[end-1]]>=guide[ahead])end--
        queue[end++]=ahead++
      }
      while(queue[first]<i-radius)first++
      const limit=guide[queue[first]]
      // Let the target rise at a comfortable 0.45 m/s² after a restriction.
      result[i]=i===0?limit:Math.min(limit,Math.sqrt((result[i-1]/3.6)**2+2*.45*STEP)*3.6)
    }
    return result
  }
  curvature(d:number){return this.curves[this.ix(d)]}
  grade(d:number){const i=this.ix(d);return (this.y[i+1]-this.y[i-1])/(2*STEP)}
  frame(d:number):Frame{
    const t=clamp((d+margin)/STEP,1,this.x.length-2), i=t|0, f=t-i
    const yaw=mix(this.heading[i],this.heading[i+1],f)
    return {x:mix(this.x[i],this.x[i+1],f),y:mix(this.y[i],this.y[i+1],f),z:mix(this.z[i],this.z[i+1],f),
      dx:-Math.sin(yaw),dz:-Math.cos(yaw),yaw,pitch:Math.atan(this.grade(d))}
  }
  place(d:number,lateral:number,height=0){
    const p=this.frame(d)
    p.x-=p.dz*lateral;p.z+=p.dx*lateral;p.y+=height
    return p
  }
}
