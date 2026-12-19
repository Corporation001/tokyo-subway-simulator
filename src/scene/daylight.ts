import * as T from 'three'
import type {LightMode} from './materials.ts'

const rad=Math.PI/180

// Fixed lighting presets, not an ephemeris. East +X, north -Z. The bright
// cloud bank in the evening panorama has no solar disc of its own.
function light(azimuth:number,altitude:number,mapLongitude:number,
  beam:number,sky:number,ground:number,haze:number,scatter:number,density:number,power:number,reflection:number){
  const a=azimuth*rad,e=altitude*rad
  const direction=new T.Vector3(Math.sin(a)*Math.cos(e),Math.sin(e),-Math.cos(a)*Math.cos(e))
  // Three samples the inverse of scene.environmentRotation.
  const yaw=mapLongitude*rad-Math.atan2(direction.z,direction.x)
  return {direction,yaw,altitude,mapLongitude,beam:new T.Color(beam),sky:new T.Color(sky),
    ground:new T.Color(ground),haze:new T.Color(haze),scatter:new T.Color(scatter),density,power,reflection}
}
export const daylight={
  day:light(207,37.95,35.94,0xfff5e1,0xc2deff,0x9daebd,0xbad9f2,0x999382,.00102,3.12,.52),
  dusk:light(299,6.3,34,0xffb764,0xd8e2ff,0xb99787,0xb4a29b,0xc4824a,.00104,2.32,.27),
  night:light(318,6.3,34,0x99bff5,0x91b9ff,0xa7897e,0x1b2941,0x28334a,.00155,.166,.035)
}

// The two dim presets reuse ONE source and its filtered reflection. Put a
// small, neutral source at the same latitude in both. Its direct illumination
// and atmospheric colour are applied separately in world space.
const litSources=new WeakSet<T.DataTexture>()
function addDisc(map:T.DataTexture){
  const {data,width,height}=map.image
  if(!(data instanceof Uint16Array)||litSources.has(map))return
  litSources.add(map)
  const {mapLongitude,altitude}=daylight.dusk
  const x=width*(.5+mapLongitude/360)-.5,y=height*(.5-altitude/180)-.5
  const extent=Math.ceil(height*.014)
  for(let j=Math.floor(y)-extent;j<=y+extent;j++)for(let i=Math.floor(x)-extent;i<=x+extent;i++){
    const r2=((x-i)**2+(y-j)**2)*(180/height)**2
    const add=82*Math.exp(-r2*11)+1.34*Math.exp(-r2*.92)
    const k=(j*width+i)*4
    for(let c=k;c<k+3;c++)data[c]=T.DataUtils.toHalfFloat(T.DataUtils.fromHalfFloat(data[c])+add)
  }
  map.needsUpdate=true
}

export const airShader=`
uniform vec3 keyDirection;
uniform vec3 airScatter;
float towardsLight(vec3 ray){
  float c=max(0.,dot(ray,keyDirection));
  return c*c*c*c*c*c;
}
vec3 airColour(vec3 air,vec3 ray){
  return air+airScatter*towardsLight(ray);
}`

// SDR clips before post-processing. Keep golden highlights on the way to
// white, with a stationary fraction of a code value on smooth gradients.
export const skyOutput=`
vec3 skyColour(vec3 light){
  #ifdef RAIL_SDR
    float p=max(max(light.r,light.g),light.b);
    float hot=.18*smoothstep(1.,3.,p)+.82*smoothstep(2.,14.,p);
    light=mix(light/max(1.,p),vec3(1.),hot);
    float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    light+=(noise-.5)*(.91/255.);
  #endif
  return max(light,vec3(0.));
}`

const skyVertex=`
varying vec3 vRay;
void main(){
  vRay=position;
  vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
  gl_Position=clip.xyww;
}`
const skyFragment=`
#include <common>
${airShader}
${skyOutput}
uniform sampler2D panorama;
uniform samplerCube radiance;
uniform vec2 skyRotation;
uniform vec3 periods;
uniform vec3 horizon;
uniform float reveal;
varying vec3 vRay;
void main(){
  vec3 ray=normalize(vRay);
  float height=max(0.,ray.y);
  vec3 p=vec3(skyRotation.x*ray.x-skyRotation.y*ray.z,ray.y,skyRotation.y*ray.x+skyRotation.x*ray.z);
  vec3 cloud=textureLod(panorama,equirectUv(p),0.).rgb;
  float l=dot(cloud,vec3(.2126,.7152,.0722));
  float sun=towardsLight(ray);
  vec3 offset=ray-keyDirection;
  float r2=dot(offset,offset);
  vec3 boundary=airColour(horizon,ray);
  vec3 c;
  if(periods.x>.5){
    float clear=smoothstep(.04,.35,(cloud.b-cloud.r)/max(.12,cloud.b));
    vec3 blue=vec3(.57,1.36,2.49);
    c=cloud*mix(vec3(1.25,1.36,1.49),blue,clear)+vec3(.028,.071,.145);
    c+=vec3(.26,.28,.29)*sun;
    c=mix(boundary,c,smoothstep(-.03,.19,height));
  }else{
    vec3 detail=cloud/(1.+.39*l);
    float pair=1./(1.+125.*r2);
    if(periods.y>.5){
      float low=1.-smoothstep(.04,.52,height);
      float vapour=smoothstep(.67,2.7,l);
      // Keep the original cloud detail instead of flattening it with haze.
      float meanSky=textureLod(radiance,p,3.6).g;
      float edge=clamp((cloud.g-meanSky)/(.65+meanSky),-.33,.38);
      vec3 tint=mix(vec3(.141,.264,.47),vec3(.82,.46,.196),low*(.28+.72*sun));
      c=detail*tint*(.65+.53*vapour+edge*.95)+boundary*low*.21;
      c+=vec3(1.,.57,.17)*(2.55*pair+.28*sun*low+1.12/(1.+1580.*r2));
      c+=vec3(1.,.78,.37)*min(16.,max(0.,l-4.7)*.51);
    }else{
      c=detail*vec3(.008,.017,.036)+boundary*.64*(1.-smoothstep(0.,.40,height));
      c+=vec3(.16,.24,.40)*(.122*pair+.064/(1.+1700.*r2));
      c+=vec3(.65,.79,1.)*min(2.2,max(0.,l-5.)*.056);
    }
  }
  c=mix(boundary,c,smoothstep(0.,.054,ray.y));
  gl_FragColor=vec4(skyColour(c*reveal),1.);
}`

/** The sky replaces the renderer's automatic background cube. It reads the
 * original panorama at full resolution, after opaque geometry, in the same
 * scene pass. The PMREM also provides the low-frequency sky for dusk. */
export class Daylight {
  readonly uniforms={
    keyDirection:{value:new T.Vector3()},airScatter:{value:new T.Color()},horizon:{value:new T.Color()},
    radiance:{value:null as T.CubeTexture|null},
    skyRotation:{value:new T.Vector2()},periods:{value:new T.Vector3()},
    reveal:{value:0},panorama:{value:null as T.Texture|null}
  }
  private dome?:T.Mesh<T.BoxGeometry,T.ShaderMaterial>
  private probes=new Map<T.DataTexture,T.WebGLCubeRenderTarget>()
  private active?:LightMode
  private closed=false
  private limited=false
  get defines(){return this.limited?{RAIL_SDR:1}:{}}
  get visible(){return this.dome?.visible??false}
  attach(scene:T.Scene,limited=false){
    this.limited=limited
    const mat=new T.ShaderMaterial({name:'Outdoor sky',vertexShader:skyVertex,fragmentShader:skyFragment,
      uniforms:this.uniforms,defines:this.defines,side:T.BackSide,depthWrite:false,fog:false,blending:T.NoBlending})
    const dome=this.dome=new T.Mesh(new T.BoxGeometry(2,2,2),mat)
    dome.frustumCulled=false;dome.visible=false;dome.renderOrder=900
    scene.add(dome)
  }
  prepare(mode:LightMode,map:T.DataTexture|undefined,makeFilter:()=>Pick<T.PMREMGenerator,'fromEquirectangular'|'dispose'>,
    station:T.WebGLCubeRenderTarget){
    if(!map||this.closed||this.probes.has(map))return
    if(mode!=='day')addDisc(map)
    // Filter from the full panorama into the same radiance layout as the
    // train-free station capture. Cube size and mip count are program keys.
    // Matching them avoids relinking every PBR surface at the portal.
    const target=new T.WebGLCubeRenderTarget(station.width,{
      type:station.texture.type,colorSpace:T.LinearSRGBColorSpace,depthBuffer:false,
      minFilter:T.LinearMipmapLinearFilter,generateMipmaps:false
    })
    target.texture.mipmaps=station.texture.mipmaps.slice()
    target.texture.isPMREMTexture=true
    target.texture.name='Outdoor radiance'
    // The panorama needs a much larger scratch cube than the station. Keep
    // only the destination, even on routes with no later station captures.
    const pmrem=makeFilter()
    try{
      pmrem.fromEquirectangular(map,target)
      this.probes.set(map,target)
    }catch(error){target.dispose();throw error}
    finally{pmrem.dispose()}
  }
  update(mode:LightMode,map:T.DataTexture|undefined,reveal:number){
    if(!this.dome||this.closed)return
    const u=this.uniforms,ref=daylight[mode]
    this.dome.visible=!!map&&reveal>0
    u.panorama.value=map??null;u.reveal.value=reveal
    if(mode!==this.active){
      this.active=mode
      u.periods.value.set(Number(mode==='day'),Number(mode==='dusk'),Number(mode==='night'))
      u.keyDirection.value.copy(ref.direction)
      u.airScatter.value.copy(ref.scatter)
      u.horizon.value.copy(ref.haze)
      u.skyRotation.value.set(Math.cos(ref.yaw),Math.sin(ref.yaw))
    }
    const probe=map&&this.probes.get(map)
    u.radiance.value=probe?.texture??null
    return probe
  }
  dispose(){
    if(this.closed)return
    this.closed=true
    if(this.dome){
      this.dome.removeFromParent();this.dome.material.dispose();this.dome.geometry.dispose()
      this.dome=undefined
    }
    this.uniforms.panorama.value=null;this.uniforms.radiance.value=null
    for(const target of this.probes.values())target.dispose()
    this.probes.clear()
  }
}
