import {CustomBlending,NormalBlending,OneMinusSrcAlphaFactor,ShaderChunk,SrcAlphaFactor,Vector2,Vector4,type Material} from 'three'

type Shader=Parameters<Material['onBeforeCompile']>[0]

// At a thin silhouette the centre of a multisampled pixel can lie well
// outside its triangle. Sample paint and baked light at a covered point.
// Leave UVs and normals alone so their derivatives remain continuous.
const vertexColour=ShaderChunk.color_pars_vertex.replace('varying vec4 vColor','centroid varying vec4 vColor')
const fragmentColour=ShaderChunk.color_pars_fragment.replace('varying vec4 vColor','centroid varying vec4 vColor')
export function coveredColour(shader:Shader){
  shader.vertexShader=shader.vertexShader.replace('#include <color_pars_vertex>',vertexColour)
  shader.fragmentShader=shader.fragmentShader.replace('#include <color_pars_fragment>',fragmentColour)
}

/** Spatial lighting inside the existing standard-material shaders. */
export class Reflections{
  readonly opening=new Vector4(0,0,-500,0)
  readonly spill=new Vector4(0,0,0,0)
  readonly rail=new Vector4()
  private viewport=new Vector2()
  private lines:Material[]=[]
  private signal?:Material

  resize(width:number,height:number){
    const changed=!!height!==!!this.viewport.y
    this.viewport.set(width,height)
    if(changed&&this.signal)this.signal.needsUpdate=true
    if(changed)for(const material of this.lines){
      material.blending=height?CustomBlending:NormalBlending
      material.needsUpdate=true
    }
  }
  dispose(){this.lines.length=0;this.signal=undefined}

  /** Give a distant lamp one stable sample on displays without MSAA.
   * Redistribute its energy rather than overexposing the green aspect. */
  signalLens(material:Material){
    this.signal=material
    const key=material.customProgramCacheKey()
    material.customProgramCacheKey=()=>this.viewport.y?'signal-lens':key
    material.onBeforeCompile=shader=>{
      if(!this.viewport.y)return
      shader.uniforms.lineViewport={value:this.viewport}
      shader.vertexShader='uniform vec2 lineViewport;\n'+shader.vertexShader.replace('#include <project_vertex>',`
        #include <project_vertex>
        #ifdef USE_INSTANCING_COLOR
          // Of the unlit instances only a signal carries HDR green.
          if(instanceColor.g>1. && gl_Position.w>1.){
            float pixels=.5*lineViewport.y*projectionMatrix[1][1]*length(instanceMatrix[0].xyz)/gl_Position.w;
            if(pixels<1.32){
              vec4 centre=projectionMatrix*modelViewMatrix*instanceMatrix[3];
              gl_Position.xy=centre.xy+(gl_Position.xy-centre.xy)*(1.32/max(.01,pixels));
              vColor.rgb*=max(.28,pixels*pixels/(1.32*1.32));
            }
          }
        #endif
      `)
    }
  }

  install(material:Material,portal:boolean,detail?:'chrome'|'steel'|'granite'){
    if(!portal&&!detail&&!material.vertexColors)return
    const narrow=detail==='steel'||detail==='chrome'
    if(narrow){
      this.lines.push(material)
      material.blending=this.viewport.y?CustomBlending:NormalBlending
      material.blendSrc=SrcAlphaFactor
      material.blendDst=OneMinusSrcAlphaFactor
    }
    const before=material.onBeforeCompile
    const key=material.customProgramCacheKey()+(portal?'|portal':'')+(detail==='steel'?'':detail??'')
    material.customProgramCacheKey=()=>narrow&&this.viewport.y?key+'|line':key
    material.onBeforeCompile=(shader,renderer)=>{
      before.call(material,shader,renderer)
      if(material.vertexColors)coveredColour(shader)
      if(portal)this.portal(shader)
      if(detail==='chrome')this.steel(shader)
      if(detail==='granite')this.stone(shader)
      if(narrow&&this.viewport.y)this.coverage(shader,detail==='steel')
    }
  }
  /** Analytic coverage for rails and overhead conductors when MSAA is
   * unavailable. Keep the original centreline, integrate the projected
   * cross-section over a pixel, and leave resolved surfaces untouched. */
  private coverage(shader:Shader,wire:boolean){
    shader.uniforms.lineViewport={value:this.viewport}
    shader.vertexShader=`uniform vec2 lineViewport;
      attribute vec4 lineSection;
      ${wire?'attribute vec2 lineRise;':''}
      varying vec2 vLine;
    `+shader.vertexShader.replace('#include <project_vertex>',`
      #include <project_vertex>
      vLine=vec2(0.,4.);
      if(lineSection.z>0. && gl_Position.w>.1){
        vec3 across=vec3(lineSection.x,0.,lineSection.y);
        float edge=lineSection.w;
        float extent=lineSection.z;
        vec2 lateral=(mat3(viewMatrix)*across).xy;
        ${wire?`
        // An oblique view sees the height of the conductor too. Project its
        // rectangular cross-section onto the normal of its screen tangent.
        vec3 v=position-cameraPosition;
        vec2 point=vec2(extent*edge,lineRise.y);
        vec2 n=vec2(v.y-point.y,point.x-dot(across,v));
        lateral=(mat3(viewMatrix)*(across*n.x+vec3(0.,n.y,0.))).xy;
        extent=dot(abs(n),vec2(extent,lineRise.x));
        edge=dot(point,n)/max(.00001,extent);
        extent/=max(.001,length(lateral));
        `:`extent*=length(lateral);`}
        float r=.5*lineViewport.y*projectionMatrix[1][1]*extent/gl_Position.w;
        float fringe=max(${wire?'.58':'.5'},1.-r)*(1.-smoothstep(.65,1.8,r));
        gl_Position.xy+=2.*fringe*edge*gl_Position.w*lateral/(lineViewport*max(.001,length(lateral)));
        vLine=vec2(edge*(r+fringe),r);
      }
    `)
    shader.fragmentShader='varying vec2 vLine;\n'+shader.fragmentShader.replace('#include <fog_fragment>',`
      #include <fog_fragment>
      float filterWidth=${wire?'1.16':'1.'};
      float a=clamp(min(2.*vLine.y,vLine.y+.5*filterWidth-abs(vLine.x))/filterWidth,0.,1.);
      gl_FragColor.a=mix(a,1.,smoothstep(.65,1.8,vLine.y));
    `)
  }
  // Illuminate the cutting beyond the lintel while the observer is still
  // inside. In reverse the roof shades the tunnel before the cab enters.
  private portal(shader:Shader){
    shader.uniforms.gatePlane={value:this.opening}
    shader.uniforms.gateLight={value:this.spill}
    shader.vertexShader=`uniform vec4 gatePlane;
      varying float vGate;
    `+shader.vertexShader.replace('#include <project_vertex>',`
      #include <project_vertex>
      vec3 atGate=cameraPosition+mvPosition.xyz*mat3(viewMatrix);
      vGate=dot(gatePlane.xy,atGate.xz)+gatePlane.z;
    `)
    shader.fragmentShader=`uniform vec4 gateLight;
      varying float vGate;
    `+shader.fragmentShader.replace('#include <opaque_fragment>',`
      float daySide=smoothstep(-6.,9.,vGate);
      outgoingLight*=1.-gateLight.w*(1.-daySide);
      outgoingLight+=diffuseColor.rgb*gateLight.rgb*daySide;
      #include <opaque_fragment>
    `)
  }
  private steel(shader:Shader){
    shader.uniforms.railLight={value:this.rail}
    shader.vertexShader='varying float vAlong;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vAlong=uv.y;
    `)
    shader.fragmentShader='uniform vec4 railLight;varying float vAlong;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
      // Reflected light advances along the crown of the rail. Average the
      // train of ceiling lights into a continuous thread at a distance.
      float along=(vAlong-railLight.x)*railLight.y+vAlong-1.25;
      float visibility=1.-smoothstep(.52,5.5,fwidth(along));
      float pool=.5+.5*cos(along*.837758);
      float crown=abs(dot(normal,normalize(vViewPosition)));
      float reflection=mix(.36,pool*pool,visibility);
      outgoingLight+=vec3(.82,.93,1.)*(railLight.z+railLight.w*reflection)*(1.-.56*crown);
      #include <opaque_fragment>
    `)
  }
  // Mirror the ceiling emitters through the granite. Project from the actual
  // eye, in the tangent frame of each platform, including curved islands.
  private stone(shader:Shader){
    shader.vertexShader=`attribute vec4 canopy;
      attribute vec2 platform;
      varying vec4 vCanopy;
    `+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec3 path=position-cameraPosition;
      vec2 across=canopy.xy;
      vec2 axis=vec2(across.y,-across.x);
      vec2 delta=vec2(dot(path.xz,across),dot(path.xz,axis));
      vec2 hit=platform+delta*(abs(canopy.w)/max(.25,-path.y));
      vCanopy=vec4(hit,canopy.z,canopy.w);
    `)
    shader.fragmentShader=`varying vec4 vCanopy;
    `+shader.fragmentShader.replace('#include <opaque_fragment>',`
      float run=length(vViewPosition);
      float width=.22+min(run,18.)*.054+roughnessFactor*.48;
      float crossWay=vCanopy.x;
      if(vCanopy.z>0.)crossWay=min(crossWay,vCanopy.z-crossWay);
      float gap=abs(fract(vCanopy.y/2.8)-.5);
      float rhythm=1.-.32*(1.-smoothstep(.018,.15,gap))*(1.-smoothstep(.27,1.6,fwidth(vCanopy.y)));
      float edge=(crossWay-(vCanopy.w<0.?.115:.72))/width;
      float side=exp2(-edge*edge);
      float next=(crossWay-2.87)/width;
      float soft=exp2(-.18*edge*edge);
      if(vCanopy.w<0.){
        float disc=(crossWay-.96)/width;
        float spacing=(.5-gap)*2.8/width;
        side+=.72*exp2(-disc*disc-spacing*spacing);
      }else side+=.78*exp2(-next*next);
      float finish=clamp(.31+dot(diffuseColor.rgb,vec3(.5,1.,.5)),.4,1.2);
      float sheen=(side*rhythm*.36+soft*.053)/(1.+.013*run*run);
      outgoingLight+=vec3(.82,.925,1.)*finish*sheen;
      #include <opaque_fragment>
    `)
  }
}
