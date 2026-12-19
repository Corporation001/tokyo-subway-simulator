import * as T from 'three'
import {unzip} from '../city.ts'
import type {Course} from '../course.ts'
import {Batch,random,tint} from './geometry.ts'
import type {Surfaces} from './materials.ts'
import {smoothstep} from '../lines.ts'

type XY=[number,number]
type RiversideData={
  banks:XY[][]
  roads:[string,string,number,XY[]][]
  buildings:[number,number,number,number,number,number][]
}
let decoded:Promise<RiversideData>|undefined
export function riverData(){
  return decoded??=unzip('/data/riverside.bin').then(buffer=>JSON.parse(new TextDecoder().decode(buffer)))
    .catch(e=>{decoded=undefined;throw e})
}
export function arakawa(c:Course,d:number){
  return c.line.code==='T'&&Math.abs(c.frame(d).x-8800)<590
}

export function riverBuildings(data:RiversideData){
  const rng=random(3103)
  return data.buildings.map(([x,z,w,l,a,known])=>{
    const h=known||Math.min(42,Math.round(5+rng()*Math.sqrt(w*l)*.68))
    return [x,z,w,l,a,h] as [number,number,number,number,number,number]
  })
}

// Along the crossing, tabulate which azimuths see lit facades. XY stores
// the strength and colour of lit windows, Z the angular height of a block.
// Interpolate between viewpoints as the train moves, without a mirror pass.
export function bankLights(data:RiversideData){
  const width=1024,height=64
  const pixels=new Uint8Array(width*height*4)
  const buildings=riverBuildings(data)
  for(let row=0;row<height;row++){
    const x=8200+(row+.5)*1200/height,z=1604+(x-8800)*.102
    for(const [bx,bz,w,l,,h] of buildings){
      const dx=bx-x,dz=bz-z,d=Math.sqrt(dx*dx+dz*dz)
      if(d<45||d>1630||h<7)continue
      const centre=(.5+Math.atan2(dz,dx)/(2*Math.PI))*width
      const half=Math.max(.7,Math.min(15,(w+l)*.23*width/(2*Math.PI*d)))
      const strength=Math.min(1,h*.039)*Math.max(0,1.-d/1630)
      const seed=(Math.imul(bx,43271)^Math.imul(bz,41293))>>>0
      for(let i=Math.floor(centre-half);i<=centre+half;i++){
        const k=4*(row*width+((i+width)%width))
        const amount=strength*(.52+.48*Math.cos(Math.PI*(i-centre)/half))
        if(amount*255>pixels[k]){
          pixels[k]=Math.round(amount*255)
          pixels[k+1]=seed%256
          pixels[k+2]=Math.min(255,Math.round((h+12)*520/d))
          pixels[k+3]=255
        }
      }
    }
  }
  const texture=new T.DataTexture(pixels,width,height)
  texture.wrapS=T.RepeatWrapping
  texture.magFilter=texture.minFilter=T.LinearFilter
  texture.needsUpdate=true
  return texture
}

// Projected centres from OSM. Road gradients, piers and cable spacing are
// approximations. Never use these heights in the train or track model.
function deckHeight(x:number,z:number,main:boolean){
  if(main)return 11.5+15*(1-smoothstep(60,586,Math.abs(z-1618)))
  return 8+11.3*Math.min(smoothstep(8110,8550,x),1-smoothstep(8840,9500,x))
}
function flyovers(b:Batch,roads:RiversideData['roads']){
  const rng=random(771)
  const v=(x:number,h:number,z:number)=>new T.Vector3(x,h,z)
  for(const [name,kind,lanes,points] of roads){
    const kiyosuna=name==='清砂大橋通り',main=kind==='motorway'&&name.includes('中央環状')
    const ramp=kind==='motorway_link'
    if(!kiyosuna&&!main&&name!=='葛西橋通り'&&!ramp)continue
    const width=kiyosuna?12.8:main?21:ramp?5:3.4*lanes+2
    for(let j=1;j<points.length;j++){
      const [ax,az]=points[j-1],[bx,bz]=points[j]
      const length=Math.hypot(bx-ax,bz-az)
      if(length<.2)continue
      const dx=(bx-ax)/length,dz=(bz-az)/length,steps=Math.ceil(length/29)
      const point=(t:number,off:number,dy:number)=>{
        const x=ax+dx*t-dz*off,z=az+dz*t+dx*off
        const y=main?deckHeight(x,z,true):kiyosuna?deckHeight(x,z,false):ramp?9:9.6
        return v(x,y+dy,z)
      }
      for(let i=0;i<steps;i++){
        const a=i*length/steps,e=(i+1)*length/steps
        const pos=point(a,0,0)
        if(pos.z<40||pos.z>3250||pos.x<7570||pos.x>10070)continue
        if(ramp&&Math.abs(pos.z-(pos.x-8800)*.102-1604)<42)continue
        const slab=(offset:number,h:number,w:number,thick:number,color:number,mat='base')=>{
          // A box's local Y follows the beam. World Y is fixed for a
          // horizontal cross-section, including on the graded approaches.
          const p=point(a-.04,offset,h),q=point(e+.04,offset,h)
          const obj=new T.Object3D()
          obj.position.addVectors(p,q).multiplyScalar(.5)
          obj.rotation.set(Math.atan2(q.y-p.y,e-a),Math.atan2(-dx,-dz),0,'YXZ')
          obj.scale.set(w,thick,p.distanceTo(q))
          obj.updateMatrix();b.add(deck,mat,obj.matrix,color)
        }
        slab(0,-1.18,width-.76,2.1,main?0x7f8284:0x969895)
        slab(0,-.1,width,.26,0x4d4e51)
        const yaw=Math.atan2(-dx,-dz)
        for(const side of [-1,1]){
          const edge=side*(width/2-.2)
          // The distant concrete parapet remains legible in the haze
          // without a continuous strip of glossy, sun-facing paint.
          if(name==='葛西橋通り')slab(edge,-.57,.56,1.36,0x849397)
          else slab(edge,-.57,.56,1.36,0xdddcd4,'paint')
          slab(edge,.31,.24,.72,0xbfc0bb)
          if(main){
            slab(edge,1.48,.18,1.62,0x87979d)
            for(const h of [.66,1.21,1.76,2.29])slab(edge,h,.23,.077,0x434e55)
          }else slab(edge,1.08,.14,.09,0xbcbebb,'steel')
          for(let t=a;t<e;t+=(kiyosuna?3.1:6.2)){
            const p=point(t,edge,main?1.12:.75)
            b.block('steel',p.x,p.y,p.z,.093,main?2.41:.68,.118,0x656a68,yaw)
            if(kiyosuna||main)b.block('steel',p.x,p.y-1.84,p.z,.63,1.46,.077,0x868782,yaw)
          }
        }
        if(!main&&!kiyosuna)continue
        const rail=(pos.x-8800)*.102+1604
        if((main&&(Math.abs(pos.z-rail)>45)&&i%2===0)||
           (kiyosuna&&pos.x>8922&&i%2===1)){
          b.block('base',pos.x,(pos.y-2.7)*.5,pos.z,width*.57,pos.y-1.25,2.8,0x98968f,yaw)
          b.block('base',pos.x,pos.y-2.46,pos.z,width*.89,1.44,3.9,0xa9a8a3,yaw)
        }
        if(kiyosuna){
          const off=(j%2===0?-1:1)*(width/2-1.12)
          const foot=point(a,off,0),cap=point(a,off,7.5)
          b.rod('steel',foot,cap,.073,0xbabdc1)
          b.rod('steel',cap,point(a,off*.65,7.5),.076,0xbabdc1)
          b.rod('strip',point(a,off*.72,7.44),point(a,off*.59,7.44),.074,0xd8d5b5)
          if(i%3===0){
            const q=point(a+5,0,1.04)
            b.block('paint',q.x,q.y,q.z,2.41,2.15,6.1,rng()>.4?0xd7d6cb:0x43536b,yaw)
          }
        }
      }
    }
  }
  // Two asymmetrical masts on the median of the parallel cable-stayed span.
  for(const [x,H] of [[8501,55],[8751,43]]){
    const point=(t:number,h:number)=>v(t,h,1583.68+(t-8369.39)*.102)
    const road=deckHeight(x,0,false)
    b.rod('paint',point(x,road),point(x,road+H),1.89,0xe8e9e4,4)
    const z=point(x,0).z
    b.block('base',x,(road-2)/2,z,4.6,road-1,18.4,0xb3b4ae,-1.672)
    b.block('base',x,1.23,z,10.74,1.27,28.4,0x848583,-1.672)
    for(const side of [-1,1])for(let k=0;k<10;k++){
      const to=x+side*(24+k*10.7)
      const p=point(x,road+H*(.39+k*.06)),q=point(to,deckHeight(to,0,false)+.55)
      b.rod('steel',p,q,.108,0x5d6972)
      b.rod('paint',p,p.clone().lerp(q,.035),.173,0xe2e0da)
      b.rod('steel',q,q.clone().lerp(p,.037),.21,0x565a60)
    }
  }
}
const deck=new T.BoxGeometry()

// Adapt the real river outline to the scene axes. The trees and verge widths
// are visual estimates, with the canals and running tracks kept clear.
export class Riverside{
  readonly root=new T.Group()
  private land:Batch
  private surfaces:T.Mesh[]=[]
  private trees:T.MeshBasicMaterial[]=[]
  private greenery:T.InstancedMesh[]=[]
  private foliage:T.Texture
  private cards:T.PlaneGeometry[]=[]
  constructor(c:Course,kit:Surfaces,water:T.ShaderMaterial,data:RiversideData,atlas:T.Texture){
    this.foliage=atlas
    atlas.colorSpace=T.SRGBColorSpace;atlas.anisotropy=4
    this.root.name='Arakawa / Nakagawa'
    this.root.visible=false
    const rng=random(30746),b=this.land=new Batch(c,kit,'Levee and grade-separated roads')
    // Low-lying terrain is below the water plane. Keep the west cutting
    // clear of the terrain fill below street level.
    b.block('base',8820,-2.3,1600,1140,6.1,3880,0x374333)
    const leaves:T.Matrix4[][]=[[],[],[],[]]
    const temp=new T.Object3D()
    for(const ring of data.banks){
      const shape=new T.Shape(ring.map(([x,z])=>new T.Vector2(x,-z)))
      const plane=new T.Mesh(new T.ShapeGeometry(shape),water)
      plane.rotation.x=-Math.PI/2;plane.position.y=1.4
      this.surfaces.push(plane);this.root.add(plane)
      for(let j=0;j<ring.length;j++){
        const [ax,az]=ring[j],[bx,bz]=ring[(j+1)%ring.length]
        const length=Math.hypot(ax-bx,az-bz),cx=.5*(ax+bx),cz=.5*(az+bz)
        if(length<.7||cx<7850||cx>9700||cz<-331||cz>3620)continue
        const dx=(bx-ax)/length,dz=(bz-az)/length,yaw=Math.atan2(-dx,-dz)
        const edge=(off:number,h:number,w:number,l:number,color:number)=>{
          b.block('base',cx-dz*off,h,cz+dx*off,w,l,length+.84,color,yaw)
        }
        edge(1.5,1.07,3.3,2.05,0x696c62)
        edge(4,1.7,5.8,1.2,0x8e9082)
        edge(17,1.8,23,1.37,0x676d44)
        edge(32,2,20,3.8,0x535f34)
        edge(36.4,3.6,4.65,.88,0x8e8d7d)
        for(let u=4;u<length;u+=5+rng()*8){
          const off=24+rng()*14
          const x=ax+dx*u-dz*off,z=az+dz*u+dx*off
          const middle=x>8890&&x<9025
          const clearance=Math.abs(z-1604-(x-8800)*.102)
          if(clearance<56||rng()<(middle?.84:.26))continue
          const h=middle?3+rng()*4:5.4+7.2*rng()
          const width=h*(.82+.57*rng())
          const type=Math.floor(rng()*4)
          for(const k of [0,1]){
            temp.position.set(x,2.53+h*.474,z)
            temp.rotation.set(0,Math.atan2(dz,-dx)+k*1.53+(rng()-.5)*.37,0)
            temp.scale.set(k?width*.8:width,h*(1-k*.074),1)
            temp.updateMatrix();leaves[type].push(temp.matrix.clone())
          }
        }
      }
    }
    const fallback=0xe8ebd4
    for(const [n,group] of leaves.entries()){
      const geometry=new T.PlaneGeometry(1,1)
      const uv=geometry.getAttribute('uv')
      const split=n<2?.51:.552, left=n%2?split:0, right=n%2?1:split
      for(let j=0;j<uv.count;j++)uv.setXY(j,left+(right-left)*uv.getX(j),n<2?.48+uv.getY(j)*.52:uv.getY(j)*.478)
      const mat=new T.MeshBasicMaterial({map:atlas,color:fallback,side:T.DoubleSide,alphaTest:.415})
      this.cards.push(geometry);this.trees.push(mat)
      const mesh=new T.InstancedMesh(geometry,mat,group.length)
      for(const [j,m] of group.entries()){
        mesh.setMatrixAt(j,m)
        mesh.setColorAt(j,tint(0xffffff,.52+.43*rng()))
      }
      this.root.add(mesh);this.greenery.push(mesh)
    }
    flyovers(b,data.roads)
    this.root.add(b.finish().group)
    b.group.traverse(o=>{o.castShadow=false;o.receiveShadow=false})
  }
  update(x:number,sun:number){
    this.root.visible=Math.abs(x-8800)<1900
    if(this.root.visible)for(const mat of this.trees)mat.color.setScalar(sun)
  }
  dispose(){
    this.root.removeFromParent()
    this.land.dispose()
    for(const m of this.surfaces)m.geometry.dispose()
    for(const m of [...this.cards,...this.greenery,...this.trees])m.dispose()
    this.foliage.dispose()
    this.root.clear()
  }
}
