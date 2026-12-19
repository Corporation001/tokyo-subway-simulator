import * as T from 'three'
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js'
const vertexShader=`varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`
const occlusion=`
uniform sampler2D zMap;
uniform vec2 px;
uniform vec2 planes;
uniform float radius;
varying vec2 vUv;
float h(vec2 p){return fract(52.982*(fract(dot(p,vec2(.06711056,.00583715)))));}
float z(vec2 p){
  float v=textureLod(zMap,p,0.).x;
  return planes.x*planes.y/(planes.y-v*(planes.y-planes.x));
}
// Screen-space contact shading, with a bounded physical radius.
// Reject discontinuities rather than darkening the far tunnel behind handrails.
float cavity(vec2 p) {
  float a=z(p);
  if(a>46.)return 1.;
  float window=clamp(radius/a,3.,57.);
  float result=0.;
  float rand=h(floor(p/px));
  vec2 d=vec2(cos(rand*6.283),sin(rand*6.283));
  mat2 turn=mat2(-.73736888,.67549029,-.67549029,-.73736888);
  for(int i=0;i<12;i++){
    float x=(float(i)+.68)/12.;
    float rad=1.35+window*x*x;
    vec2 delta=d*rad*px;
    float pos=a-z(p+delta);
    float neg=a-z(p-delta);
    float bias=a*.00075+.0004;
    float r=rad*a*px.y*.84;
    float lo=clamp((pos-bias)/(r+.0001),-1.,1.);
    float hi=clamp((neg-bias)/(r+.0001),-1.,1.);
    float occ=max(0.,lo+hi);
    float dist=min(pos>0.?pos:1.,neg>0.?neg:1.);
    result+=occ*(1.-smoothstep(.085,.48,dist));
    d=turn*d;
  }
  return clamp(1.-result*.084,.35,1.);
}

void main(){
  float ao=cavity(vUv);
  float depth=log2(1.+min(50.,z(vUv)))/6.;
  gl_FragColor=vec4(ao,depth,0.,1.);
}`
const post=`
uniform sampler2D frame;
uniform sampler2D halo;
uniform sampler2D occlusionMap;
uniform vec2 px;
uniform float exposure;
uniform float fx;
varying vec2 vUv;
float h(vec2 p){return fract(52.982*(fract(dot(p,vec2(.06711056,.00583715)))));}
// Only average contact light, never the underlying colours. Depth in
// the green channel keeps thin poles and straps clear of the background.
float filterAO(vec2 tc){
  vec2 center=texture2D(occlusionMap,tc).rg;
  if(center.y>.92)return 1.;
  float sum=center.x*1.5,weight=1.5;
  for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++){
    int d=i*i+j*j;
    if(d==0||d>5)continue;
    vec2 sampleAO=texture2D(occlusionMap,tc+vec2(float(i),float(j))*px).rg;
    float dz=220.*(sampleAO.y-center.y);
    float w=1./((1.+.33*float(d))*(1.+dz*dz));
    sum+=sampleAO.x*w;
    weight+=w;
  }
  return sum/weight;
}
// One gain for the three linear channels. The toe keeps a little separation
// in the tunnel. Only light sources enter the near-white part of the curve.
vec3 curve(vec3 x){
  x=max(x,vec3(0.));
  float p=max(x.r,max(x.g,x.b));
  float y=dot(x,vec3(.2126,.7152,.0722));
  float t=p-.18*(p-y)/(1.+1.45*p);
  float gain=(2.35*t+.109)/(t*(2.35*t+.458)+.23);
  return mix(x,vec3(p),.82*smoothstep(1.45,9.,p))*gain;
}
void main(){
  vec2 tc=vUv;
  vec2 v=(tc-.5);
  vec3 hdr=texture2D(frame,tc).rgb;
  vec3 glow=texture2D(halo,tc).rgb;
  float ao=fx>.5?filterAO(tc):1.;
  vec3 c=curve((hdr*ao+glow*.154)*(exposure*(1.012-.252*dot(v,v))));
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
  gl_FragColor.rgb+=(h(tc/px)-.5)*.0059;
}`
const bright=`
uniform sampler2D inputFrame;
uniform vec2 pixel;
varying vec2 vUv;
// Extract only excess radiance. Normalised Karis weights keep an isolated
// glint from lighting the whole quarter-resolution footprint.
vec4 tap(vec2 tc){
  vec3 c=clamp(texture2D(inputFrame,tc).rgb,0.,12.);
  float l=dot(c,vec3(.2126,.7152,.0722));
  #ifdef RAIL_HDR
    const float threshold=1.38;
    const float knee=.35;
  #else
    const float threshold=.905;
    const float knee=.09;
  #endif
  float q=clamp(l-threshold+knee,0.,2.*knee);
  float excess=max(l-threshold,q*q*(.25/knee));
  return vec4(c*(excess/max(l,.0001)),1.)/(1.+.36*l);
}
void main(){
  vec4 sum=tap(vUv-pixel)+tap(vUv+pixel)
    +tap(vUv+vec2(pixel.x,-pixel.y))+tap(vUv+vec2(-pixel.x,pixel.y));
  gl_FragColor=vec4(sum.rgb/sum.a,1.);
}`
const blur=`
uniform sampler2D inputFrame;
uniform vec2 delta;
varying vec2 vUv;
void main(){
  vec3 col=texture2D(inputFrame,vUv).rgb*.19648255;
  col+=(texture2D(inputFrame,vUv+delta*1.4117647).rgb+texture2D(inputFrame,vUv-delta*1.4117647).rgb)*.296906965;
  col+=(texture2D(inputFrame,vUv+delta*3.2941176).rgb+texture2D(inputFrame,vUv-delta*3.2941176).rgb)*.09447040;
  col+=(texture2D(inputFrame,vUv+delta*5.1764706).rgb+texture2D(inputFrame,vUv-delta*5.1764706).rgb)*.01038136;
  gl_FragColor=vec4(col,1.);
}`
export class Film {
  private main:T.WebGLRenderTarget
  private a:T.WebGLRenderTarget
  private b:T.WebGLRenderTarget
  private ao:T.WebGLRenderTarget
  private contact:T.ShaderMaterial
  private radiance?:T.WebGLCubeRenderTarget
  private probeCam?:T.CubeCamera
  private dissolve=new T.ShaderMaterial({
    name:'Station radiance',side:T.BackSide,blending:T.NoBlending,depthTest:false,depthWrite:false,
    vertexShader:T.ShaderLib.cube.vertexShader,
    uniforms:{baseEnv:{value:null},platformEnv:{value:null},weight:{value:0},lod:{value:0},yaw:{value:new T.Vector2()}},
    fragmentShader:`
      uniform samplerCube baseEnv,platformEnv;
      uniform float weight,lod;
      uniform vec2 yaw;
      varying vec3 vWorldDirection;
      void main(){
        vec3 ray=vWorldDirection;
        vec3 world=vec3(yaw.x*ray.x-yaw.y*ray.z,ray.y,yaw.y*ray.x+yaw.x*ray.z);
        gl_FragColor=mix(textureLod(baseEnv,world,lod),textureLod(platformEnv,ray,lod),weight);
      }`
  })
  private probeBox=new T.Mesh(new T.BoxGeometry(5,5,5),this.dissolve)
  private result:T.ShaderMaterial
  private glow:T.ShaderMaterial
  private gauss:T.ShaderMaterial
  private quad:FullScreenQuad
  private renderer:T.WebGLRenderer
  private hdr:boolean
  private high=true
  exposure=.8
  get colorSpace(){return this.hdr?'HDR':'SDR'}
  constructor(renderer:T.WebGLRenderer){
    this.renderer=renderer
    this.hdr=renderer.extensions.has('EXT_color_buffer_float')
    const type=this.hdr?T.HalfFloatType:T.UnsignedByteType
    this.main=new T.WebGLRenderTarget(16,16,{type,depthTexture:new T.DepthTexture(16,16,T.UnsignedIntType)})
    this.a=new T.WebGLRenderTarget(4,4,{type,depthBuffer:false})
    this.b=this.a.clone()
    this.ao=new T.WebGLRenderTarget(16,16,{type,format:T.RGFormat,depthBuffer:false,
      minFilter:T.NearestFilter,magFilter:T.NearestFilter})
    this.contact=new T.ShaderMaterial({vertexShader,fragmentShader:occlusion,depthTest:false,depthWrite:false,uniforms:{
      zMap:{value:this.main.depthTexture},px:{value:new T.Vector2()},planes:{value:new T.Vector2()},radius:{value:36}
    }})
    this.result=new T.ShaderMaterial({vertexShader,fragmentShader:post,depthTest:false,depthWrite:false,uniforms:{
      frame:{value:this.main.texture},halo:{value:this.a.texture},occlusionMap:{value:this.ao.texture},
      exposure:{value:1},fx:{value:1},px:{value:new T.Vector2()}
    }})
    this.glow=new T.ShaderMaterial({defines:this.hdr?{RAIL_HDR:1}:{},vertexShader,fragmentShader:bright,depthTest:false,depthWrite:false,uniforms:{
      inputFrame:{value:this.main.texture},pixel:{value:new T.Vector2()}
    }})
    this.gauss=new T.ShaderMaterial({vertexShader,fragmentShader:blur,depthTest:false,depthWrite:false,uniforms:{
      inputFrame:{value:this.a.texture},delta:{value:new T.Vector2()}
    }})
    this.quad=new FullScreenQuad(this.result)
  }
  resize(w:number,h:number,high:boolean,samples:number){
    const msaa=Math.min(this.renderer.capabilities.maxSamples,samples)
    if(this.main.samples!==msaa){this.main.dispose();this.main.samples=msaa}
    this.high=high
    this.main.setSize(w,h)
    this.a.setSize(Math.max(1,w>>2),Math.max(1,h>>2));this.b.setSize(this.a.width,this.a.height)
    this.result.uniforms.px.value.set(1/w,1/h)
    this.ao.setSize(high?w:1,high?h:1)
    this.contact.uniforms.radius.value=h*.085
    this.contact.uniforms.px.value.set(1/w,1/h)
    this.glow.uniforms.pixel.value.set(1/w,1/h)
  }
  /** Blend already-filtered radiance at each roughness level only while
   * crossing the station boundary. Match the approach map's direction
   * exactly so it does not rotate when the blend begins. */
  blendProbe(base:T.WebGLCubeRenderTarget,station:T.WebGLCubeRenderTarget,t:number,angle=0){
    if(t<=0)return base.texture
    if(t>=1)return station.texture
    if(!this.radiance){
      const target=this.radiance=new T.WebGLCubeRenderTarget(base.width,{
        type:T.HalfFloatType,colorSpace:T.LinearSRGBColorSpace,depthBuffer:false,
        minFilter:T.LinearMipmapLinearFilter,generateMipmaps:false
      })
      target.texture.mipmaps=base.texture.mipmaps.slice()
      target.texture.isPMREMTexture=true
      this.probeCam=new T.CubeCamera(1,10,target)
    }
    const u=this.dissolve.uniforms,target=this.radiance
    u.baseEnv.value=base.texture;u.platformEnv.value=station.texture;u.weight.value=t
    u.yaw.value.set(Math.cos(angle),Math.sin(angle))
    for(let lod=0;lod<target.texture.mipmaps.length;lod++){
      const side=target.width>>lod
      target.viewport.set(0,0,side,side)
      u.lod.value=this.probeCam!.activeMipmapLevel=lod
      this.dissolve.uniformsNeedUpdate=true
      this.probeCam!.update(this.renderer,this.probeBox)
    }
    target.viewport.set(0,0,target.width,target.height)
    return target.texture
  }
  preparePasses(camera:T.Camera,pmrem:T.PMREMGenerator){
    // Start linking the post-processing programs while textures are in flight.
    // Compile each pass for its actual output color space.
    const r=this.renderer,old=r.getRenderTarget()
    const geometry=new T.PlaneGeometry(2,2)
    try{
      r.setRenderTarget(this.a)
      pmrem.compileEquirectangularShader()
      if(this.hdr&&this.high)pmrem.compileCubemapShader()
      const passes=this.high?[this.glow,this.gauss,this.contact]:[this.glow,this.gauss]
      r.compile(new T.Mesh(geometry,passes),camera)
      r.setRenderTarget(null)
      r.compile(new T.Mesh(geometry,this.result),camera)
    }finally{r.setRenderTarget(old);geometry.dispose()}
  }
  prepare(scene:T.Scene,camera:T.PerspectiveCamera,objects:T.Object3D=scene,startOnly=false){
    // Match the linear offscreen target. Compiling on the default sRGB
    // framebuffer creates a second, unused material variant.
    const renderer=this.renderer,previous=renderer.getRenderTarget()
    renderer.setRenderTarget(this.main)
    try{
      if(startOnly){renderer.compile(objects,camera,scene);return}
      return renderer.compileAsync(objects,camera,scene)
    }
    finally{renderer.setRenderTarget(previous)}
  }
  render(scene:T.Scene,camera:T.PerspectiveCamera){
    const r=this.renderer
    r.info.reset()
    r.setRenderTarget(this.main)
    r.render(scene,camera)
    r.setRenderTarget(this.a)
    this.quad.material=this.glow;this.quad.render(r)
    const u=this.gauss.uniforms
    this.quad.material=this.gauss
    for(const k of this.high?[.8,2.4]:[1.5]){
      u.inputFrame.value=this.a.texture;u.delta.value.set(k/this.a.width,0)
      r.setRenderTarget(this.b);this.quad.render(r)
      u.inputFrame.value=this.b.texture;u.delta.value.set(0,k/this.a.height)
      r.setRenderTarget(this.a);this.quad.render(r)
    }
    const v=this.result.uniforms
    if(this.high){
      this.contact.uniforms.planes.value.set(camera.near,camera.far)
      r.setRenderTarget(this.ao)
      this.quad.material=this.contact;this.quad.render(r)
    }
    v.exposure.value=this.exposure;v.fx.value=Number(this.high)
    r.setRenderTarget(null)
    this.quad.material=this.result;this.quad.render(r)
  }
  dispose(){
    this.radiance?.dispose();this.dissolve.dispose();this.probeBox.geometry.dispose()
    for(const t of [this.main,this.a,this.b,this.ao,this.contact,this.result,this.glow,this.gauss,this.quad])t.dispose()
  }
}
