import * as T from 'three'
import type {Course,Frame} from '../course.ts'
import type {Surfaces} from './materials.ts'
export const PI=Math.PI, HALF=PI/2
export type Shade=string|number|T.Color
export type ProfilePoint=[x:number,y:number,brightness?:number]
type Buffer={p:number[],uv:number[],c:number[],i:number[],floor?:number[],ceiling?:number[],line?:number[],rise?:number[]}
// Width zero marks a single edge. A negative height selects the downlights
// and single strip used at the two compact, historic platforms.
type Canopy={edge:number,inward:number,centre:number,width:number,height:number}
type Collection={shape:T.BufferGeometry;material:T.Material;matrices:number[];colors:number[]}
const white=new T.Color(0xffffff)
const instanceColor=new T.Color(),rodMatrix=new T.Matrix4()
const yAxis=new T.Vector3(0,1,0)
const unitBox=new T.BoxGeometry()
const unitTube=new T.CylinderGeometry(.5,.5,1,10,1)
const unitPillar=new T.CylinderGeometry(.5,.5,1,28,1)
const unitPlane=new T.PlaneGeometry()
const tmp=new T.Object3D(),quat=new T.Quaternion(),axis=new T.Vector3(),tmpVec=new T.Vector3(),tmpScale=new T.Vector3()
export function random(seed:number){
  let n=seed|0
  return ()=>((n=(Math.imul(n,1664525)+1013904223)|0)>>>0)/4294967296
}
export const tint=(s:Shade,b:number)=>new T.Color(s).multiplyScalar(b)
export function coord(p:Frame,x:number,y:number){
  return new T.Vector3(p.x-p.dz*x,p.y+y,p.z+p.dx*x)
}
export class Batch{
  course:Course
  kit:Surfaces
  group=new T.Group()
  private frames=new Map<number,Frame>()
  private collections=new Map<string,Collection>()
  private meshes=new Map<string,Buffer>()
  private ownGeometry:T.BufferGeometry[]=[]
  private instances:T.InstancedMesh[]=[]
  private slideAxes?:Float32Array[]
  private translation=0
  private signs?:Set<string>
  ownSign(key:string){
    this.signs??=new Set()
    if(!this.signs.has(key)){this.signs.add(key);this.kit.ownSign(key)}
  }
  constructor(course:Course,kit:Surfaces,name=''){
    this.course=course;this.kit=kit;this.group.name=name
  }
  frame(d:number){
    let p=this.frames.get(d)
    if(!p){p=this.course.frame(d);this.frames.set(d,p)}
    return p
  }
  coord(d:number,x:number,y:number){return coord(this.frame(d),x,y)}
  /** d = distance along track, x = right, y = railhead height. */
  place(shape:T.BufferGeometry,material:string,d:number,x:number,y:number,w:number,h:number,length:number,color:Shade=white,ry=0,rx=0,rz=0){
    const p=this.frame(d)
    tmp.position.set(p.x-p.dz*x,p.y+y,p.z+p.dx*x)
    tmp.scale.set(w,h,length)
    tmp.rotation.set(rx,p.yaw+ry,rz,'YXZ')
    tmp.updateMatrix()
    this.add(shape,material,tmp.matrix,color)
  }
  add(shape:T.BufferGeometry,key:string,matrix:T.Matrix4,color:Shade){
    const hash=shape.id+'-'+key
    let col=this.collections.get(hash)
    if(!col){
      col={shape,material:this.kit.material(key),matrices:[],colors:[]}
      this.collections.set(hash,col)
    }
    // Pack values immediately. Track fittings otherwise keep thousands of
    // short-lived Matrix4 / Color objects alive until the batch is finished.
    matrix.toArray(col.matrices,col.matrices.length)
    instanceColor.set(color).toArray(col.colors,col.colors.length)
  }
  box(key:string,d:number,x:number,y:number,w:number,h:number,l:number,c:Shade=white,ry=0,rx=0,rz=0){
    this.place(unitBox,key,d,x,y,w,h,l,c,ry,rx,rz)
  }
  block(key:string,x:number,y:number,z:number,w:number,h:number,l:number,c:Shade=white,yaw=0){
    tmp.position.set(x,y,z);tmp.scale.set(w,h,l);tmp.rotation.set(0,yaw,0)
    tmp.updateMatrix();this.add(unitBox,key,tmp.matrix,c)
  }
  pole(key:string,d:number,x:number,y:number,r:number,h:number,c:Shade=white){
    this.place(r>.16?unitPillar:unitTube,key,d,x,y,r*2,h,r*2,c)
  }
  face(key:string,d:number,x:number,y:number,w:number,h:number,yaw:number,c:Shade=white,rx=0){
    this.place(unitPlane,key,d,x,y,w,h,1,c,yaw,rx)
  }
  rod(key:string,a:T.Vector3,b:T.Vector3,r:number,color:Shade=white,width=0){
    axis.subVectors(b,a);const len=axis.length()
    if(len<.00001)return
    quat.setFromUnitVectors(yAxis,axis.normalize())
    tmpVec.addVectors(a,b).multiplyScalar(.5)
    tmpScale.set(width||2*r,len,2*r)
    this.add(width?unitBox:unitTube,key,rodMatrix.compose(tmpVec,quat,tmpScale),color)
  }
  pipe(key:string,start:number,end:number,x:number,y:number,r:number,color:Shade=white){
    this.rod(key,this.coord(start,x,y),this.coord(end,x,y),r,color)
  }
  /** Sweep a profile through a curve. UVs in metres keep texture detail constant. */
  sweep(key:string,a:number,b:number,points:ProfilePoint[],color:Shade=white,tile=1,step=3.2,shift?:((d:number)=>number),
    lum?:((d:number,x:number,y:number)=>number),profile?:Canopy|'wire'){
    if(b<=a+.0001)return
    let buf=this.meshes.get(key)
    if(!buf){buf={p:[],uv:[],c:[],i:[]};this.meshes.set(key,buf)}
    const rgb=new T.Color(color),parts=Math.ceil((b-a)/step),span=points.length
    const canopy=typeof profile==='object'?profile:undefined
    const radius=profile==='wire'||key==='chrome'?Math.abs(points[span-1][0]-points[0][0])*.5:0
    const rise=profile==='wire'?(points[1][1]-points[0][1])*.5:0
    if(key==='steel'||key==='chrome')buf.line??=[]
    if(key==='steel')buf.rise??=[]
    const diffs=[0]
    for(let j=1;j<span;j++)diffs[j]=diffs[j-1]+Math.hypot(points[j][0]-points[j-1][0],points[j][1]-points[j-1][1])
    for(let i=0;i<=parts;i++){
      const d=a+(b-a)*i/parts,p=this.frame(d),offset=shift?shift(d):0
      for(let j=0;j<span;j++){
        const [xx,y,k]=points[j]
        const x=xx+offset
        const index=buf.p.length/3
        const brightness=(k??1)*(lum?lum(d,x,y):1)
        buf.p.push(p.x-p.dz*x,p.y+y,p.z+p.dx*x)
        buf.c.push(rgb.r*brightness,rgb.g*brightness,rgb.b*brightness)
        buf.uv.push(diffs[j]/tile,d/tile)
        if(buf.line)buf.line.push(-p.dz,p.dx,radius,radius?(xx-points[0][0]-radius)/radius:0)
        if(buf.rise)buf.rise.push(rise,rise?y-points[0][1]-rise:0)
        if(canopy){
          const {edge,inward,centre,width,height}=canopy
          buf.floor??=[];buf.ceiling??=[]
          buf.floor.push((x-edge)*inward,d-centre)
          buf.ceiling.push(-p.dz*inward,p.dx*inward,width,height)
        }
        // Vertical winding also works for the inside of arches with DoubleSide.
        if(i&&j)buf.i.push(index-span-1,index-span,index,index-span-1,index,index-1)
      }
    }
  }
  finish(){
    for(const {shape,material,matrices,colors} of this.collections.values()){
      const mesh=new T.InstancedMesh(shape,material,matrices.length/16)
      mesh.receiveShadow=material instanceof T.MeshStandardMaterial
      mesh.castShadow=mesh.receiveShadow&&!material.transparent
      mesh.instanceMatrix.array.set(matrices)
      mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(colors),3)
      mesh.computeBoundingSphere()
      this.instances.push(mesh)
      this.group.add(mesh)
    }
    this.collections.clear()
    for(const [key,b] of this.meshes){
      const geom=new T.BufferGeometry()
      geom.setAttribute('position',new T.Float32BufferAttribute(b.p,3))
      geom.setAttribute('uv',new T.Float32BufferAttribute(b.uv,2))
      geom.setAttribute('color',new T.Float32BufferAttribute(b.c,3))
      if(b.line)geom.setAttribute('lineSection',new T.Float32BufferAttribute(b.line,4))
      if(b.rise)geom.setAttribute('lineRise',new T.Float32BufferAttribute(b.rise,2))
      if(b.floor&&b.ceiling){
        geom.setAttribute('platform',new T.Float32BufferAttribute(b.floor,2))
        geom.setAttribute('canopy',new T.Float32BufferAttribute(b.ceiling,4))
      }
      geom.setIndex(b.i)
      geom.computeVertexNormals();geom.computeBoundingSphere()
      const mesh=new T.Mesh(geom,this.kit.material(key,true))
      if(b.line)mesh.renderOrder=901 // integrate the narrow edges over the sky
      mesh.receiveShadow=true
      this.ownGeometry.push(geom)
      this.group.add(mesh)
    }
    // Positions are already in world metres. Even the moving screen doors
    // update the instance buffer, never the transforms of these meshes.
    this.group.matrixAutoUpdate=false
    for(const part of this.group.children)part.matrixAutoUpdate=false
    this.meshes.clear();this.frames.clear()
    return this
  }
  /** Translate all of a gate's leaves along their local Z axes. */
  slide(distance:number){
    if(distance===this.translation)return
    // Repeatedly adding small deltas to a Float32 world position can
    // move a leaf by centimetres after a reversal. Store the closed
    // position and the unit direction once, only for moving parts.
    this.slideAxes??=this.instances.map(mesh=>{
      const a=mesh.instanceMatrix.array,axes=new Float32Array(mesh.count*4)
      for(let j=0,k=0;j<a.length;j+=16,k+=4){
        const length=Math.hypot(a[j+8],a[j+10])||1
        axes[k]=a[j+12];axes[k+1]=a[j+14]
        axes[k+2]=a[j+8]/length;axes[k+3]=a[j+10]/length
      }
      return axes
    })
    this.translation=distance
    for(let i=0;i<this.instances.length;i++){
      const mesh=this.instances[i],a=mesh.instanceMatrix.array,axes=this.slideAxes[i]
      for(let j=0,k=0;j<a.length;j+=16,k+=4){
        a[j+12]=axes[k]-distance*axes[k+2]
        a[j+14]=axes[k+1]-distance*axes[k+3]
      }
      mesh.instanceMatrix.needsUpdate=true
    }
  }
  dispose(){
    this.slideAxes=undefined
    this.group.removeFromParent()
    this.signs?.forEach(key=>this.kit.dropSign(key));this.signs?.clear()
    this.instances.forEach(m=>m.dispose())
    this.ownGeometry.forEach(g=>g.dispose())
    this.group.clear()
  }
}
