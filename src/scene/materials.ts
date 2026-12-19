import * as T from 'three'
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js'
import {random} from './geometry.ts'
import {Daylight} from './daylight.ts'
import {coveredColour,Reflections} from './reflections.ts'
import type {Preferences} from '../ui.ts'
export const font='"Noto Sans JP Variable","Yu Gothic UI",sans-serif'
export const latin='"Inter Variable",Arial,sans-serif'
export function canvasMap(w:number,h:number,draw:(ctx:CanvasRenderingContext2D,w:number,h:number)=>void,readBack=false){
  const canvas=document.createElement('canvas')
  canvas.width=w;canvas.height=h
  const ctx=canvas.getContext('2d',{willReadFrequently:readBack})!
  draw(ctx,w,h)
  const tex=new T.CanvasTexture(canvas)
  tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=8
  return tex
}
const names={cement:'concrete_wall_009',liner:'concrete_slab_wall_02',bed:'concrete_floor_03',stone:'gravel_floor',granite:'granite_tile_03',tile:'long_white_tiles',porcelain:'interior_tiles',grime:'metal_plate_02'}
const dim={cement:1.82,liner:2.1,bed:2.5,stone:1.7,granite:1.8,tile:1.27,porcelain:1.9,grime:2}
export type LightMode='day'|'dusk'|'night'
export function lightingMode(choice:Preferences['light']):LightMode{
  if(choice!=='real')return choice
  const date=new Date(Date.now()+32400000)
  const hour=date.getUTCHours()+date.getUTCMinutes()/60
  const k=Math.cos((date.getUTCMonth()-.12)*Math.PI/6)
  const dawn=5.4+1.15*k,dusk=17.6-1.11*k
  return hour<dawn-.55||hour>dusk+.58?'night':hour<dawn+.52||hour>dusk-.64?'dusk':'day'
}
type Mat=T.MeshStandardMaterial|T.MeshBasicMaterial
export class Surfaces{
  readonly daylight=new Daylight()
  readonly reflections=new Reflections()
  private hasExterior=false
  readonly tile=dim
  private textures=new Set<T.Texture>()
  private items=new Map<string,Mat>()
  private copies=new Map<string,Mat>()
  private signUsers=new Map<string,number>()
  private skyJobs=new Map<'sky'|'darkSky',Promise<void>>()
  stationEnv?:T.DataTexture
  sky?:T.DataTexture
  darkSky?:T.DataTexture
  facades!:T.Texture
  private released=false
  constructor(){
    this.set('base',new T.MeshStandardMaterial({roughness:.64,metalness:.08}))
    this.set('rubber',new T.MeshStandardMaterial({roughness:.91}))
    this.set('paint',new T.MeshStandardMaterial({roughness:.26,metalness:.19}))
    this.set('steel',new T.MeshStandardMaterial({roughness:.33,metalness:.76}))
    this.set('chrome',new T.MeshStandardMaterial({roughness:.16,metalness:.91}))
    this.set('glass',new T.MeshStandardMaterial({color:0xbddeea,roughness:.12,metalness:.4,transparent:true,opacity:.185,depthWrite:false}))
    this.set('light',new T.MeshBasicMaterial())
    this.reflections.signalLens(this.material('light'))
    this.set('dim',new T.MeshBasicMaterial({color:new T.Color(.48,.48,.48)}))
    this.set('gloom',new T.MeshBasicMaterial({color:0x020509}))
    this.set('red',new T.MeshBasicMaterial({color:new T.Color(2.8,.065,.02)}))
    this.set('lamp',new T.MeshBasicMaterial({color:new T.Color(3.6,3.56,3.39)}))
    this.set('strip',new T.MeshBasicMaterial({color:new T.Color(1.44,1.5,1.54)}))
    this.set('shadow',new T.MeshBasicMaterial({transparent:true,opacity:.72,depthWrite:false,color:0x050708,map:this.keep(canvasMap(128,128,(ctx,w,h)=>{
      const gr=ctx.createRadialGradient(w/2,h/2,0,w/2,h/2,w/2)
      gr.addColorStop(0,'#fff');gr.addColorStop(.44,'#ffffffdc');gr.addColorStop(.8,'#ffffff27');gr.addColorStop(1,'#ffffff00')
      ctx.fillStyle=gr;ctx.fillRect(0,0,w,h)
    }))}))
    this.tactile()
  }
  keep<M extends T.Texture>(tex:M):M{if(this.released)tex.dispose();else this.textures.add(tex);return tex}
  set(key:string,m:Mat){
    m.side=T.DoubleSide;m.forceSinglePass=true;m.name=key
    if(this.released)m.dispose()
    else this.items.set(key,m)
    return key
  }
  has(key:string){return this.items.has(key)}
  sign(key:string,texture:T.Texture,brightness=.92){
    this.keep(texture)
    return this.set(key,new T.MeshBasicMaterial({map:texture,color:new T.Color(brightness,brightness,brightness)}))
  }
  // The same 100 m mark can occur in two different 60 m track batches.
  // Release its map as soon as the final visible owner is gone.
  ownSign(key:string){
    this.signUsers.set(key,(this.signUsers.get(key)??0)+1)
  }
  dropSign(key:string){
    const users=this.signUsers.get(key)??0
    if(users>1)this.signUsers.set(key,users-1)
    else if(users){
      this.signUsers.delete(key)
      this.remove([key])
    }
  }
  remove(keys:string[]){
    for(const key of keys){
      const m=this.items.get(key)
      if(!m)continue
      if(m.map){m.map.dispose();this.textures.delete(m.map)}
      m.dispose();this.items.delete(key)
    }
  }
  material(key:string,vertex=false):Mat{
    const mat=this.items.get(key)
    if(!mat)throw Error('Unknown material '+key)
    if(!vertex)return mat
    if(!this.copies.has(key)){
      const m=mat.clone()
      m.vertexColors=true
      // Three's clone does not copy shader hooks. Swept profiles have
      // metric UVs of their own rather than the instanced patina below.
      if(m instanceof T.MeshStandardMaterial)this.reflections.install(m,this.hasExterior,
        key==='chrome'||key==='steel'||key==='granite'?key:undefined)
      else m.onBeforeCompile=coveredColour
      this.copies.set(key,m)
    }
    return this.copies.get(key)!
  }
  private tactile(){
    for(const bump of [true,false]){
      const texture=canvasMap(256,256,(c,w,h)=>{
        c.fillStyle='#f6c128';c.fillRect(0,0,w,h)
        const rng=random(4771)
        for(let n=0;n<7000;n++){
          c.fillStyle=rng()>.5?'#fff2':'#2222';c.fillRect(rng()*w,rng()*h,1.5,1.5)
        }
        c.strokeStyle='#a67316';c.lineWidth=3;c.strokeRect(0,0,w,h)
        for(let i=0;i<(bump?5:4);i++)for(let j=0;j<(bump?5:1);j++){
          const x=w/(bump?5:4)*(i+.5),y=bump?h/5*(j+.5):h/2
          c.beginPath()
          if(bump)c.arc(x,y,12,0,Math.PI*2)
          else c.roundRect(x-10,9,20,h-18,6)
          c.shadowColor='#693d02';c.shadowBlur=3;c.shadowOffsetY=4
          c.fillStyle='#ffe15a';c.fill()
          c.shadowOffsetY=0;c.shadowBlur=0;c.strokeStyle='#ffda48';c.lineWidth=1;c.stroke()
        }
      })
      texture.wrapS=texture.wrapT=T.RepeatWrapping
      this.keep(texture)
      this.set(bump?'bumps':'ribs',new T.MeshStandardMaterial({map:texture,bumpMap:texture,bumpScale:.04,roughness:.49}))
    }
  }
  private async environment(key:'stationEnv'|'sky'|'darkSky',name:string){
    const map=await new HDRLoader().loadAsync('/materials/'+name+'.hdr')
    if(this.released){map.dispose();return}
    map.mapping=T.EquirectangularReflectionMapping
    this[key]=this.keep(map)
  }
  loadStation(){return this.environment('stationEnv','dresden_station_night')}
  loadSky(light:LightMode){
    if(this.released)return Promise.resolve()
    const key=light==='day'?'sky':'darkSky'
    const existing=this.skyJobs.get(key)
    if(existing)return existing
    const job=this.environment(key,key==='sky'?'kloofendal_38d_partly_cloudy_puresky':'qwantani_dusk_1_puresky')
      .catch(error=>{this.skyJobs.delete(key);throw error})
    this.skyJobs.set(key,job)
    return job
  }
  releaseStationSource(){
    const map=this.stationEnv
    if(!map)return
    this.textures.delete(map);map.dispose();this.stationEnv=undefined
  }
  async load(options:{
    progress:(value:number)=>void;prime:(key:string,texture:T.Texture)=>Promise<void>
    ginza:boolean;outside:boolean;light:LightMode;finishes:Set<string>
  }){
    const {progress,prime,ginza,outside,light,finishes}=options
    this.hasExterior=outside
    const loader=new T.TextureLoader()
    // The ballast in way.ts is only used on outdoor tracks other than G.
    const materials=Object.entries(names).filter(([key])=>{
      if(key==='stone')return outside&&!ginza
      if(key==='tile'||key==='porcelain')return finishes.has(key)
      return true
    })
    const total=materials.length*3+1+Number(ginza)+(outside?2:0)
    let done=0
    const step=()=>{if(!this.released)progress(++done/total)}
    const print=async()=>{
      const img=this.keep(await loader.loadAsync('/art/posters.png'))
      if(this.released)return
      img.colorSpace=T.SRGBColorSpace;img.anisotropy=8
      for(let n=0;n<4;n++){
        const t=this.keep(img.clone())
        t.offset.set(n%2*.5+.002,(n<2?.5:0)+.002);t.repeat.set(.496,.496)
        this.set('ad'+n,new T.MeshBasicMaterial({map:t,color:new T.Color(.86,.86,.86)}))
      }
      step()
    }
    await Promise.all([
      ginza?loader.loadAsync('/art/boulevard.png').then(tex=>{
        if(this.released){tex.dispose();return}
        tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=8
        this.sign('street-print',tex,.57)
        for(const amber of [false,true]){
          const insert=canvasMap(192,768,(p,w,h)=>{
            const rng=random(amber?326:1811)
            const glow=p.createLinearGradient(0,0,0,h)
            for(const [pos,value] of (amber?
              [[0,'#fff2cd'],[.09,'#f9d28d'],[.42,'#baa16a'],[.82,'#bba376'],[.96,'#ffda97'],[1,'#fff9eb']]:
              [[0,'#f6f99b'],[.15,'#9aad72'],[.44,'#384f53'],[.58,'#2e434e'],[.94,'#b5bb69'],[1,'#f9f8a9']]) as [number,string][])glow.addColorStop(pos,value)
            p.fillStyle=glow;p.fillRect(0,0,w,h)
            for(let n=0;n<1500;n++){
              p.fillStyle=rng()>.45?'#1a0a0007':'#ffffff0c'
              p.fillRect(rng()*w,0,1,h*(.6+.4*rng()))
            }
            for(let n=0;n<4500;n++){
              p.fillStyle=rng()>.5?'#3c1d0625':'#ffffff1a';p.fillRect(rng()*w,rng()*h,1+rng()*3,1+rng()*3)
            }
          })
          this.sign(amber?'ochre-post':'jade-post',insert,amber?.83:.65)
        }
        step()
      }):undefined,
      print(),
      outside?this.loadSky(light).then(step):undefined,
      outside?loader.loadAsync('/art/facades.png').then(tex=>{
        if(this.released){tex.dispose();return}
        tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=8;this.facades=this.keep(tex);step()
      }):undefined,
      ...materials.map(async([key,name])=>{
        const [map,normalMap,roughnessMap]=await Promise.all(['Diffuse','nor_gl','Rough'].map(async type=>{
          const tex=this.keep(await loader.loadAsync('/materials/'+name+'_'+type+'.jpg'))
          tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.anisotropy=type==='Diffuse'?8:4
          if(type==='Diffuse')tex.colorSpace=T.SRGBColorSpace
          if(!this.released)await prime(key,tex)
          step();return tex
        }))
        const glossy=['granite','tile','porcelain'].includes(key)
        this.set(key,new T.MeshStandardMaterial({
          map,normalMap,roughnessMap,normalScale:new T.Vector2().setScalar(glossy?.48:key==='stone'?1.25:.88),
          roughness:key==='granite'?.47:glossy?.55:.94,metalness:key==='grime'?.56:glossy?.1:0
        }))
      })
    ])
    if(this.released)return
    // The faces of instanced moulded parts are far smaller than one metre.
    // Sample in local object metres to avoid stretching a full concrete slab
    // over one clamp, sleeper or steel post.
    const patina=(this.material('bed') as T.MeshStandardMaterial).map!
    const railParts:Record<string,number>={base:.25,steel:.115,rubber:.17,paint:.085,chrome:.051,sleeper:.49,column:.38}
    this.set('sleeper',new T.MeshStandardMaterial({roughness:.91}))
    this.set('column',new T.MeshStandardMaterial({roughness:.83}))
    for(const [key,amount] of Object.entries(railParts)){
      const m=this.material(key)
      m.customProgramCacheKey=()=> 'built-surface-v1'
      m.onBeforeCompile=shader=>{
        shader.uniforms.patina={value:patina}
        shader.uniforms.amount={value:amount}
        shader.vertexShader='varying vec3 vMould;varying vec3 vScale;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
          #include <begin_vertex>
          vScale=vec3(1.);
          #ifdef USE_INSTANCING
            vScale=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
          #endif
          vMould=position;
        `)
        shader.fragmentShader='varying vec3 vMould;varying vec3 vScale;uniform sampler2D patina;uniform float amount;\n'+shader.fragmentShader
          .replace('#include <roughnessmap_fragment>',`
            #include <roughnessmap_fragment>
            vec3 obj=vMould*vScale;
            vec2 patchCoord=obj.xz+obj.y*vec2(.57,.85);
            vec3 dustMap=texture2D(patina,patchCoord*.46).rgb;
            float grain=texture2D(patina,patchCoord*3.3).g;
            vec3 dust=clamp(dustMap*2.76+grain*1.29,vec3(.08),vec3(2.0));
            vec3 dis=min((.5-abs(vMould))*vScale,vec3(1.));
            float bevel=min(max(dis.x,dis.y),min(max(dis.y,dis.z),max(dis.x,dis.z)));
            float corner=1.-smoothstep(.0,.0029,bevel);
            float floorAO=1.-smoothstep(.0,.12,abs((.5+vMould.y)*vScale.y));
            diffuseColor.rgb*=mix(vec3(1.),dust,amount)*(1.-floorAO*amount*.52);
            diffuseColor.rgb+=vec3(corner*.019);
            roughnessFactor=clamp(roughnessFactor+(grain-.2)*amount,.05,1.);
          `)
      }
    }
    if(outside)for(const m of this.items.values()){
      if(m instanceof T.MeshStandardMaterial)this.reflections.install(m,true)
    }
  }
  dispose(){
    this.released=true
    this.daylight.dispose()
    this.reflections.dispose()
    this.skyJobs.clear()
    for(const m of [...this.items.values(),...this.copies.values()])m.dispose()
    for(const t of this.textures)t.dispose()
    this.items.clear();this.copies.clear();this.textures.clear();this.signUsers.clear()
  }
}
