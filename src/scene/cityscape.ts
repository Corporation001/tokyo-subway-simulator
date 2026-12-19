import {airShader} from './daylight.ts'
import * as T from 'three'
import {unzip} from '../city.ts'
import {Clearance} from './clearance.ts'
import {riverData,riverBuildings} from './riverside.ts'
import {Batch,random,PI,tint} from './geometry.ts'
import {canvasMap,type LightMode, type Surfaces} from './materials.ts'
import type {Course} from '../course.ts'

type Block=[x:number,z:number,w:number,l:number,angle:number,height:number]
const tile=176
const key=(i:number,j:number)=>i+','+j
let cached:Promise<Map<string,Block[]>>|undefined
async function parse(){
  const arr:Block[]=JSON.parse(new TextDecoder().decode(await unzip('/data/buildings.bin')))
  const all=new Map<string,Block[]>()
  for(const b of arr){
    const k=key(Math.floor(b[0]/tile),Math.floor(b[1]/tile))
    if(!all.has(k))all.set(k,[])
    all.get(k)!.push(b)
  }
  return all
}
// Pane limits in pixels within each 627 px source module. The window
// openings, balcony parapets and office spandrels are different on every
// sheet. Keep four-by-four alternatives for occupancy and curtain colour.
const panes=[
  {x:[[58,112],[118,170],[316,369],[374,438],[445,500]],y:[[90,131],[269,313],[450,497]]},
  {x:[[67,124],[130,183],[358,385],[393,425],[431,481],[488,524]],y:[[81,129],[266,311],[450,497]]},
  {x:[[46,107],[113,171],[188,242],[249,305],[324,377],[383,440],[458,512],[520,579]],y:[[42,128],[219,305],[399,485],[581,623]]},
  {x:[[7,59],[66,118],[125,177],[185,242],[249,311],[318,372],[379,431],[439,496],[505,557],[565,620]],y:[[23,116],[152,244],[278,369],[403,498],[533,621]]}
]
function windowLight(n:number){
  const rng=random(n+8191),layout=panes[n]
  // These sheets are uploaded once. Back them with a CPU canvas to keep
  // four deferred gradient draws off the first visible skyline frame.
  const map=canvasMap(1024,1024,p=>{
    p.fillStyle='#000';p.fillRect(0,0,1024,1024)
    for(let y=0;y<4;y++)for(let x=0;x<4;x++){
      p.save();p.translate(x*256,y*256);p.scale(256/(.494*1254),256/(.494*1254));p.translate(-3.762,-3.762)
      for(const [a,b] of layout.y){
        let occupied=false,tone=''
        for(const [i,[l,r]] of layout.x.entries()){
          if(i===0||i%2===0||rng()<.31){
            occupied=rng()<(n>1?.39:.57)
            tone=n>1?(rng()<.31?'#ffda94':'#c5dfef'):(rng()<.28?'#e4eff8':'#ffd28a')
          }
          if(!occupied)continue
          const height=b-a
          const shade=rng()>.78?rng()*.57*height:0
          const glow=p.createLinearGradient(0,a,0,b)
          glow.addColorStop(0,tone);glow.addColorStop(.5,tone+'df');glow.addColorStop(1,tone+'79')
          p.globalAlpha=.47+rng()*.5
          p.fillStyle=glow;p.fillRect(l,a+shade,r-l,height-shade)
          p.fillStyle=tone+'63';p.fillRect(l,a,r-l,shade)
          if(n<2&&rng()>.32){
            for(let j=0;j<6;j++){p.fillStyle='#44271044';p.fillRect(l+j*(r-l)/6,a,3,height)}
          }
          if(n>=2&&shade<4){p.fillStyle='#fcfffc';p.fillRect(l+7,a+14,r-l-14,3)}
          if(i%3===1&&rng()>.58){p.fillStyle='#151921b3';p.fillRect(l+3,b-height*.27,(r-l)*.53,height*.27)}
        }
      }
      p.restore()
    }
  },true)
  map.wrapS=map.wrapT=T.RepeatWrapping
  return map
}
function facade(kit:Surfaces,n:number,mode:LightMode){
  const id='facade'+n+mode
  if(kit.has(id))return id
  const night=mode==='night',day=mode==='day'
  const tex=kit.facades
  // The window pattern depends on the facade, not the sun. Only its
  // emissive intensity changes between dusk and night.
  const other='facade'+n+(night?'dusk':'night')
  const shared=kit.has(other)?(kit.material(other) as T.MeshStandardMaterial).emissiveMap:null
  const lit=day?undefined:shared??kit.keep(windowLight(n))
  const mat=new T.MeshStandardMaterial({map:tex,roughness:n===3?.27:.78,metalness:n===3?.26:.03})
  if(lit){mat.emissiveMap=lit;mat.emissive.set(0xfff8ec);mat.emissiveIntensity=night?1.62:.42}
  // The four regions differ only by uniforms. Share the GL program.
  mat.customProgramCacheKey=()=> 'city-uv3'
  mat.onBeforeCompile=shader=>{
    shader.uniforms.keyDirection=kit.daylight.uniforms.keyDirection
    shader.uniforms.airScatter=kit.daylight.uniforms.airScatter
    shader.uniforms.region={value:new T.Vector2((n%2)*.5,n<2?.5:0)}
    shader.uniforms.moduleSize={value:new T.Vector2(n===3?18:11,n===3?18.5:10)}
    shader.vertexShader='uniform vec2 moduleSize;\n'+shader.vertexShader.replace('#include <uv_vertex>',`
      #include <uv_vertex>
      #ifdef USE_INSTANCING
        vec2 scale=vec2(abs(normal.x)>.4 ? length(instanceMatrix[2].xyz) : length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz));
        vMapUv=uv*max(vec2(1.),floor(scale/moduleSize+.45));
        vec2 buildingSeed=fract(instanceMatrix[3].xz*vec2(.17317,.0912));
        if(buildingSeed.y>.5)vMapUv.x=-vMapUv.x;
        #ifdef USE_EMISSIVEMAP
          vEmissiveMapUv=(vMapUv+floor(buildingSeed*4.))*.25;
        #endif
      #endif
    `)
    shader.fragmentShader=airShader+'\nuniform vec2 region;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
      vec2 uvRect=region+.003+fract(vMapUv)*.494;
      vec4 building=textureGrad(map,uvRect,dFdx(vMapUv)*.494,dFdy(vMapUv)*.494);
      diffuseColor*=building;
    `).replace('#include <fog_fragment>',`
      #ifdef USE_FOG
        vec3 ray=normalize((vec4(-vViewPosition,0.)*viewMatrix).xyz);
        float veil=1.-exp(-fogDensity*fogDensity*vFogDepth*vFogDepth);
        gl_FragColor.rgb=mix(gl_FragColor.rgb,airColour(fogColor,ray),veil);
      #endif
    `)
  }
  return kit.set(id,mat)
}
export class Skyline{
  private all=new Map<string,Block[]>()
  private distant:[...Block,number][]=[]
  private horizon?:Batch
  private farKey=''
  private built=new Map<string,Batch>()
  private last=''
  private scene:T.Scene
  private kit:Surfaces
  private c:Course
  private floor?:T.Mesh
  private envelope!:Clearance
  private gravelUploads=0
  private facadeUploaded=false
  private nextUpload=-Infinity
  constructor(scene:T.Scene,kit:Surfaces,c:Course){this.scene=scene;this.kit=kit;this.c=c}
  async load(){
    if(!this.c.track.zones.some(z=>!z[1]))return
    this.envelope=new Clearance(this.c)
    const [all,sky]=await Promise.all([cached??=parse().catch(e=>{cached=undefined;throw e}),unzip('/data/sky.bin')])
    this.all=all;this.distant=JSON.parse(new TextDecoder().decode(sky))
    if(this.c.line.code==='T'){
      for(const building of riverBuildings(await riverData()))this.distant.push([...building,1])
    }
  }
  prepare(mode:LightMode){
    if(!this.all.size)return
    if(!this.floor){
      this.floor=new T.Mesh(new T.PlaneGeometry(3800,3800),new T.MeshStandardMaterial({color:0x434a47,roughness:.9}))
      this.floor.rotation.x=-PI/2;this.floor.visible=false;this.scene.add(this.floor)
    }
    const sample=new Batch(this.c,this.kit,'Facade materials')
    for(let n=0;n<4;n++)sample.block(facade(this.kit,n,mode),0,0,0,1,1,1)
    // The approach to a cutting can be the first instanced concrete wall.
    // Its shader differs from the swept tunnel lining. Include it in the
    // existing hidden compilation sample, before the first visible section.
    if(this.kit.has('cement'))sample.block('cement',0,0,0,1,1,1)
    sample.group.visible=false
    this.scene.add(sample.finish().group)
    return sample
  }
  /** Spread the first outdoor texture uploads over separate frames. The
   * ballast enters the track buffer first, then the buildings at 335 m.
   * Keep at most two extra sheets ready ahead of each group. Jumping past
   * this preparation never delays the normal draw or changes its range. */
  primeApproach(d:number,mode:LightMode,renderer:Pick<T.WebGLRenderer,'initTexture'>){
    if(d<this.nextUpload)return
    if(!this.c.tunnel(d)){this.nextUpload=Infinity;return}
    this.nextUpload=d+5
    if(this.gravelUploads<2&&!this.c.tunnel(d+580)){
      const stone=this.kit.has('stone')&&this.kit.material('stone')
      if(stone instanceof T.MeshStandardMaterial){
        const map=this.gravelUploads===0?stone.map:stone.normalMap
        this.gravelUploads++
        if(map)renderer.initTexture(map)
        return
      }
      this.gravelUploads=2
    }
    if(this.c.tunnel(d+450))return
    if(!this.facadeUploaded){
      renderer.initTexture(this.kit.facades)
      this.facadeUploaded=true
    }else if(mode!=='day'){
      const mat=this.kit.material(facade(this.kit,0,mode))
      if('emissiveMap' in mat&&mat.emissiveMap)renderer.initTexture(mat.emissiveMap)
      this.nextUpload=Infinity
    }
  }
  private distanceBlocks(cx:number,cz:number,mode:LightMode){
    const k=key(Math.floor(cx/580),Math.floor(cz/580))+mode
    if(k===this.farKey)return
    this.farKey=k
    this.horizon?.dispose()
    const b=this.horizon=new Batch(this.c,this.kit,'Tokyo skyline')
    const colors=[0xedeef1,0xcac1b5,0xe2d6c9,0xbcb8aa,0xbac2c5].map(v=>new T.Color(v))
    const paint=new T.Color(),types:string[]=[]
    for(const block of this.distant){
      const x=block[0],y=block[1]
      if((x-cx)**2+(y-cz)**2>2480**2)continue
      const [,,w,l,azimuth,h,ground]=block
      const type=h>34?3:h>17?2:h>10?1:0
      const id=types[type]??=facade(this.kit,type,mode)
      const ink=(Math.imul(x,43271)^Math.imul(y,41293))>>>0
      paint.copy(colors[ink%colors.length]).multiplyScalar(.68+(ink%300)*.001)
      const extension=x>6630&&x<10940&&y>-340&&y<3630?4:24
      const bottom=Math.max(ground-extension,this.envelope.floor(x,y,w,l,azimuth*.001))
      const high=ground+h
      if(high>bottom+.18)b.block(id,x,(high+bottom)*.5,y,w,high-bottom,l,paint,-azimuth*.001)
    }
    this.scene.add(b.finish().group)
    this.horizon.group.traverse(o=>{o.castShadow=false;o.receiveShadow=false})
  }
  update(d:number,mode:LightMode){
    if(!this.all.size)return
    const p=this.c.frame(d)
    const i=Math.floor(p.x/tile),j=Math.floor(p.z/tile)
    const active=!this.c.tunnel(d)||!this.c.tunnel(d+335)||!this.c.tunnel(d-335)
    const aboveWater=this.c.track.water?.some(([a,b])=>a-225<d&&d<b+220)
    if(active)this.distanceBlocks(p.x,p.z,mode)
    if(this.horizon)this.horizon.group.visible=active
    if(this.floor){
      this.floor.position.set(p.x,aboveWater?Math.min(-5,p.y-10):p.y-8.4,p.z)
    }
    const k=key(i,j)+mode+active
    if(k===this.last)return
    if(!this.last.includes(mode)){
      for(const b of this.built.values())b.dispose()
      this.built.clear()
    }
    this.last=k
    const need=new Set<string>()
    if(active){
      this.floor!.position.set(p.x,aboveWater?Math.min(-5,p.y-10):p.y-8.4,p.z)
      for(let a=i-3;a<=i+3;a++)for(let z=j-3;z<=j+3;z++){
        const id=key(a,z)
        need.add(id)
        if(this.built.has(id))continue
        const buildings=this.all.get(id)
        const b=new Batch(this.c,this.kit,'City '+id)
        const rng=random(a*27217+z*19183)
        if(buildings)for(const [x,y,w,l,yaw,height] of buildings){
          const area=w*l
          const h=height||Math.min(72,Math.round((area>160?2+rng()*Math.sqrt(area)/4:1+rng()*2)*3.1))
          const type=h<=8?0:h<16?1:h<34?2:3
          const datum=this.ground(x,y)
          const low=this.envelope.floor(x,y,w+.2,l+.23,yaw*.001)
          const depth=Math.min(54,datum-low)
          const paint=tint([0xd2d6d3,0xffeddf,0xcec8b9,0xe9ded4][rng()*4|0],.57+rng()*.47)
          const bottom=Math.max(datum,low),top=h+datum
          if(top<bottom+.2)continue
          if(depth>0)b.block('base',x,datum+.015-depth*.5,y,w-.03,depth+.03,l-.03,0x696665,-yaw*.001)
          b.block(facade(this.kit,type,mode),x,(top+bottom)*.5,y,w,top-bottom,l,paint,-yaw*.001)
          b.block('base',x,h+datum,y,w+.2,.27,l+.23,0x808381,-yaw*.001)
          if(w>4&&l>5)b.block('base',x,h+datum+.8,y,Math.min(4,w*.33),1.6,Math.min(4,l*.52),0x9b9e9e,-yaw*.001)
        }
        this.built.set(id,b.finish());this.scene.add(b.group)
      }
    }
    if(this.floor)this.floor.visible=active
    for(const [key,b] of this.built)if(!need.has(key)){b.dispose();this.built.delete(key)}
  }
  private ground(x:number,y:number){
    let best=Infinity,nearest=0
    for(const p of this.c.track.path){
      const r=(p[0]-x)**2+(p[1]-y)**2
      if(r<best){best=r;nearest=p[2]}
    }
    return this.c.surfaceLevel(nearest)-.4
  }
  dispose(){
    this.horizon?.dispose()
    for(const b of this.built.values())b.dispose()
    if(this.floor){this.floor.removeFromParent();this.floor.geometry.dispose();(this.floor.material as T.Material).dispose()}
  }
}
