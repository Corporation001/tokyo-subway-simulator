import {
  DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, MeshDepthMaterial, MeshStandardMaterial,
  Color, RepeatWrapping, Vector2, Vector4, type Texture
} from 'three'
import type { Coatings } from './geometry'
import type { TrainSpec } from './fleet'
import { coveredColour } from '../scene/reflections.ts'

/** Four independent, train-scale material signals with mipmapped sampling. */
function makeGrain() {
  const size=256
  const bytes=new Uint8Array(size*size*4)
  let seed=10253
  const noise=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296
  for(let y=0;y<size;y++) {
    const stripe=120*(noise()-.5)
    for(let x=0;x<size;x++) {
      const i=4*(y*size+x)
      bytes[i]=noise()*255
      bytes[i+1]=128+stripe+noise()*115-57
      bytes[i+2]=noise()>.975 ? noise()*255:118+noise()*20
      bytes[i+3]=75+105*noise()+((x+y)%3===0?47:-24)
    }
  }
  const map=new DataTexture(bytes,size,size)
  map.wrapS=map.wrapT=RepeatWrapping
  map.magFilter=LinearFilter
  map.minFilter=LinearMipmapLinearFilter
  map.generateMipmaps=true
  map.needsUpdate=true
  return map
}
const varyings=`
  varying vec4 vRail;
  varying vec3 vCar;
  varying vec3 vCarEye;
  varying vec3 vCarNormal;
`
// Reuse exactly the same moving surface in the colour and shadow passes.
const motionUniforms=`
  attribute vec4 railFinish;
  attribute vec2 railSlide;
  uniform vec2 railDoors;
  uniform vec4 railSize;
  uniform vec4 railMotion;
`
const windowProjection=`
  uniform vec4 railSun;
  uniform vec4 railPortal;
  uniform vec4 railPlatform;
  uniform vec4 railBridge;
  varying vec3 vSun;
  varying vec3 vRun;
`
const projectLight=`
  vec2 carPoint=(modelMatrix*vec4(transformed,1.)).xz;
  vSun=railSun.xyz*mat3(modelMatrix);
  vRun=vec3(dot(railPortal.xy,carPoint)+railPortal.z,
            dot(railPlatform.xy,carPoint)+railPlatform.z,
            dot(railBridge.xy,carPoint)+railBridge.z);
`
const deformation=`
  #include <begin_vertex>
  transformed.z += dot(railDoors, railSlide);
  if (railFinish.w == 9.0 || railFinish.w == 12.0) {
    float direction = railFinish.w == 12.0 ? -1.0 : 1.0;
    float pendulum = clamp(railSize.y+1.884-position.y,0.0,.35);
    float lateral = sin(railMotion.x*4.1+position.z*.43*direction)*railMotion.z;
    transformed.z += direction * pendulum * (railMotion.y+.12*lateral);
    transformed.x += direction * pendulum * lateral;
  }
`
const textureLayer=`
  // Woven moquette, speckled vinyl, bare brushed metal and lacquer.
  float coat = vRail.w;
  float micro = 0.0;
  float deckGlow = 0.0;
  float lumen = vRail.z;
  float vHeight = vCar.y - railSize.y;
  vec3 eye = normalize(vCarEye);
  if (coat > 0.5) {
    vec2 plane = vec2(vCar.z+vCar.x, vHeight);
    if(coat<2.5) {
      vec2 grain = texture2D(railNoise, plane * vec2(.40, 2.45)).rg - 0.5;
      micro = grain.x * .042 + grain.y * .18;
      diffuseColor.rgb *= 1.0 + micro*(coat>1.5?.84:.30);
      // Slight rail-dust patina along the bottom sill.
      if (vHeight<.3) diffuseColor.rgb *= 0.9+smoothstep(-.18,.22,vHeight)*.10;
    } else if(coat<3.5) {
      vec2 seatUV = vec2(vCar.z, vHeight+abs(vCar.x));
      vec4 tex = texture2D(railNoise,seatUV*1.52)-0.5;
      float fleck = texture2D(railNoise, seatUV*.30).r-.5;
      float weave = texture2D(railNoise, seatUV*.65).a-.5;
      micro = .36*tex.a+.27*tex.r;
      diffuseColor.rgb *= 1.0+micro+.29*fleck+.40*weave;
      // Moquette patterns are sampled in physical millimetres. Reduce their
      // contrast before they slip below the pixel footprint on distant seats.
      vec2 texel=seatUV*vec2(110.0,138.0);
      float visibility=1.0-smoothstep(.11,.67,max(fwidth(texel.x),fwidth(texel.y)));
      float motif=0.0;
      if(railCloth<.5){
        float tuft=texture2D(railNoise,seatUV*vec2(.12,.22)).r;
        // Ginza's warm flecked pile uses short, multidirectional yarns.
        motif=.28*(tuft-.5)+.19*(weave+fleck);
        diffuseColor.g*=.73+.29*tuft;
        diffuseColor.b*=.88;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.,.847,.612),.029+.044*tuft);
      } else if(railCloth<1.5) {
        motif=.38*(float(abs(fract(texel.x*.4)-.5)<.23)-.48);
      } else if(railCloth<2.5) {
        vec2 pp=fract(texel*vec2(.78,.67)+sin(seatUV.y*22.0)*.16)-.5;
        motif=(1.0-smoothstep(.09,.22,length(pp)))*.78-.087;
      } else {
        vec2 pp=fract(texel*vec2(.37,.57))-.5;
        motif=.46*(1.0-smoothstep(.055,.15,abs(abs(pp.x)-abs(pp.y))))-.175;
      }
      diffuseColor.rgb*=1.0+motif*visibility;
      if(railProfile==2.0 && vHeight>.395 && diffuseColor.r>diffuseColor.g*1.55) {
        // Dark selvedges fade continuously into the crimson backrest.
        float start=railBays.x+railBays.z+.111;
        float edge=abs(fract((vCar.z-start)/railPitch)-.50)*2.0;
        float jacquard=sin(seatUV.y*388.0+edge*8.0)*visibility;
        float fade=(1.0-smoothstep(.25,.965,edge+.061*jacquard))*
                    (1.0-smoothstep(.704,.813,vHeight));
        diffuseColor.rgb=mix(vec3(.020,.017,.023)*(1.0+micro),diffuseColor.rgb*.82,.055+.945*fade);
      }
      if(railProfile==3.0) {
        float grey=dot(diffuseColor.rgb,vec3(.23,.60,.17));
        float panel=texture2D(railNoise,seatUV*vec2(.086,.043)).g-.50;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(grey),.48)*(1.0+.53*panel);
      }
      float distanceToWall=railSize.x-abs(vCar.x);
      float crease=smoothstep(.0,.078,abs(vHeight-.44)+abs(distanceToWall-.242));
      diffuseColor.rgb*=.42+.58*crease;
      diffuseColor.rgb*=1.0-.31*(1.0-smoothstep(.391,.445,vHeight));
    } else if(coat<4.5) {
      vec4 marks = texture2D(railNoise, vCar.xz*1.64)-0.5;
      float grains = texture2D(railNoise, vCar.xz*.72).b-.5;
      float uneven = texture2D(railNoise, vCar.xz*.087).r-.5;
      float gap = abs(vCar.x);
      float ao = 1.0-.63*smoothstep(railSize.x-.77,railSize.x-.08,gap);
      micro = marks.r*.19;
      diffuseColor.rgb *= ao*(1.0+marks.b*1.04+grains*.73+micro+uneven*.054);
      diffuseColor.rgb += max(0.0,marks.b-.10)*.35;
      // Local planar projection of the ceiling light diffusers in polished linoleum.
      float hit = abs(vCar.x - vCarEye.x * 2.10 / max(vCarEye.y,.01));
      float blur=.205+.225*(1.0-abs(eye.y));
      float dist=abs(hit-.57+marks.r*.038+uneven*.055);
      float line=1.0-smoothstep(.018,blur,dist);
      float wide=1.0-smoothstep(.04,blur+.74,dist);
      float stripZ=vCar.z-vCarEye.z*2.10/max(vCarEye.y,.01);
      float joins=.56+.44*smoothstep(.008,.125,abs(fract(stripZ/2.18)-.5));
      float wet=railProfile==4.0?1.16:railProfile==1.0?.98:.71;
      deckGlow=ao*(.046*wide+wet*joins*line*(.042+.143*pow(1.0-abs(eye.y),2.0)))*(1.0+.25*uneven);
    } else if(coat<5.5) {
      float wood=texture2D(railNoise,vec2(vHeight*.15,vCar.x*1.87)).g-.5;
      float grain=texture2D(railNoise,vec2(vHeight*.03,vCar.x*.22)).g-.5;
      diffuseColor.rgb*=1.09+.33*wood+.32*grain;
    } else if(coat<7.5){
      vec2 sampleUV = vCar.xy + vCar.z*vec2(.713,.587);
      vec4 powder = texture2D(railNoise,sampleUV*4.65)-.5;
      float wear = texture2D(railNoise,sampleUV*.31).r-.5;
      micro = .25*powder.r+.11*powder.a+.044*wear;
      diffuseColor.rgb *= 1.0+micro+.065*wear;
      diffuseColor.rgb += max(0.0,powder.b-.24)*.055;
    } else if(coat>14.5){
      vec2 coords=vCar.xy+vec2(vCar.z,vCar.z*.26);
      vec2 resin=texture2D(railNoise,coords*vec2(1.12,1.54)).ra-.5;
      micro=.083*resin.x+.042*resin.y;
      diffuseColor.rgb*=1.0+.204*micro;
    }
  }
  float roughnessFactor=clamp(vRail.x+micro, .07, 1.0);
  float metalnessFactor=vRail.y;
`
const shading=`
  vec3 localEye=normalize(vCarEye);
  vec3 localN=normalize(vCarNormal);
  if(dot(localEye,localN)<0.0) localN=-localN;
  vec3 bounce=reflect(-localEye,localN);
  vec3 warm=vec3(1.0,.962,.923);
  float gap=railSize.x-abs(vCar.x);
  float atDoor=abs(mod(vCar.z-railBays.x+.5*railBays.y,railBays.y)-.5*railBays.y);
  float seatShadow=smoothstep(railBays.z-.02,railBays.z+.27,atDoor);
  float cabinY=vCar.y-railSize.y;
  if(abs(coat-8.0)<.25 || abs(coat-10.0)<.25) {
    float door=(vCar.x<0.0)!=(coat>9.5)?railDoors.x:railDoors.y;
    float closing=step(.01,door)*step(door,.985);
    float on=step(.01,door)*(1.0-closing*.81*step(0.0,sin(railMotion.x*18.85)));
    outgoingLight=mix(vec3(.046,.019,.011),vec3(3.1,.45,.034),on);
  } else if(lumen > 1.85) {
    outgoingLight += warm*diffuseColor.rgb*lumen;
  } else if(lumen > .13) {
    // Local area lights, not the sun, determine most of the interior exposure.
    // Direct and indirect scene light can still fall across the saloon.
    vec3 nLight=vec3(.57-vCar.x,2.105-cabinY,.12);
    vec3 fLight=vec3(-.57-vCar.x,2.105-cabinY,-.12);
    float l1=max(0.0,dot(normalize(nLight),localN));
    float l2=max(0.0,dot(normalize(fLight),localN));
    float diff=l1/(1.0+.19*dot(nLight,nLight))+l2/(1.0+.19*dot(fLight,fLight));
    float lamps=.998+.036*cos(2.88*vCar.z)+.016*sin(vCar.z*1.011);
    float occ=.40+.60*smoothstep(-.09,.27,gap);
    occ=mix(occ,1.0,smoothstep(.76,1.20,cabinY));
    occ*=1.0-.57*(1.0-smoothstep(.24,.78,gap))*seatShadow*(1.0-smoothstep(.03,.42,cabinY));
    occ*=1.0-.30*(1.0-smoothstep(0.0,.35,abs(cabinY-1.76)))*smoothstep(.48,1.11,abs(vCar.x));
    occ*=1.0-.28*(1.0-smoothstep(.0,.058,abs(cabinY-.824)))*smoothstep(.48,1.11,abs(vCar.x));
    occ*=1.0-.35*(1.0-smoothstep(.0,.093,abs(atDoor-railBays.z-.108)))*smoothstep(.6,1.16,abs(vCar.x));
    float ceiling=smoothstep(1.81,2.16,cabinY);
    float aisles=.92+.08*cos((abs(vCar.x)-.57)*8.0);
    // Pale wall panels and light coves feed soft light back into the saloon.
    // Avoid raising the exposure of the cab, emissive signs or the exterior.
    float pale=smoothstep(.28,.72,dot(diffuseColor.rgb,vec3(.24,.62,.14)));
    float returnLight=(railProfile==1.0?.23:.132)*pale*smoothstep(.45,.65,lumen);
    float lightEnergy=lumen*(.486+.51*diff+.49*ceiling+returnLight)*lamps*aisles;
    float down=1.0-.29*smoothstep(.0,.96,-localN.y);
    vec3 indoors=diffuseColor.rgb*warm*lightEnergy*down;
    if(lumen<.40)indoors*=.50;
    float rim=clamp(1.0-dot(localN,localEye),0.0,1.0);
    if(coat>2.5 && coat<3.5){
      // Grazing sheen is desaturated and subtle on the upright velvet pile.
      float softness=pow(rim,2.5)*.058+.005;
      indoors+=mix(warm,diffuseColor.rgb,.37)*softness*down;
    }
    if(coat>14.5 || abs(coat-9.0)<.1 || abs(coat-12.0)<.1){
      float diffuser=pow(max(0.0,bounce.y),5.5);
      float edge=.022+.075*pow(rim,3.2);
      float strip=1.0-smoothstep(.025,.20,abs(bounce.y-.61));
      indoors+=warm*(edge+.041*strip+.11*diffuser);
      if(coat>14.5)indoors+=vec3(.037,.032,.027)*smoothstep(1.20,1.94,cabinY);
    }
    // Brushed rails see a compressed view of the windows, lights and lower seats.
    if(metalnessFactor>.6){
      float bar=smoothstep(.69,.957,bounce.y);
      float bandAngle=bounce.z*.67+bounce.x*.65+.028*cos(vCar.z*3.11);
      float blur=clamp(fwidth(bandAngle),.01,.85);
      float railBands=1.0-smoothstep(.016,.115+blur*.29,abs(bandAngle-.453));
      float windowBand=1.0-smoothstep(.095,.45,abs(bounce.y-.08));
      float downGlow=1.0-smoothstep(.025,.31,abs(bandAngle+.50));
      float chromeLight=.052+.24*(1.0-windowBand)+1.08*railBands+1.03*bar+.122*downGlow;
      chromeLight=mix(chromeLight,.355,smoothstep(.26,.72,blur));
      indoors=diffuseColor.rgb*vec3(.953,.974,1.0)*chromeLight+railSeat*.043*downGlow;
    }
    float attenuation=lumen<.40?.305:.162;
    outgoingLight=occ*(indoors+totalDiffuse*attenuation+totalSpecular*.395);
    if(coat>5.5&&coat<7.5){
      float dashboard=smoothstep(railSize.z-1.25,railSize.z-.31,-vCar.z);
      float hood=1.0-.57*smoothstep(.84,1.11,cabinY)*dashboard;
      vec3 grazing=vec3(.017,.021,.022)*pow(1.0-max(0.0,dot(localEye,localN)),3.0);
      outgoingLight=outgoingLight*hood+grazing;
    }
    if(coat>3.5&&coat<4.5){
      float horizon=1.0-abs(localEye.y);
      float trace=1.0-smoothstep(.22,.75,abs(abs(vCar.x)-.565));
      outgoingLight+=(.016+.056*horizon*horizon)*warm*occ*trace;
      outgoingLight+=railSeat*.026*trace*seatShadow*occ;
    }
    outgoingLight+=deckGlow*warm;
    // Trace from the receiver back to the side wall in this car's own
    // frame. Slots in the door leaves and the larger fixed windows follow
    // the fleet's actual pitch, pocket depth, sill and head height.
    float platformLight=1.-smoothstep(railPlatform.w-3.,railPlatform.w+9.,abs(vRun.y));
    float openSky=smoothstep(-9.,12.,vRun.x)*(1.-.84*platformLight);
    float sunlit=1.-smoothstep(.9,1.98,railPortal.w);
    float receiver=smoothstep(.27,.61,lumen)*(1.-smoothstep(1.66,2.04,cabinY));
    float glassLevel=1.-smoothstep(.33,1.04,abs(cabinY-1.26));
    float reflected=glassLevel*(1.-smoothstep(.24,1.48,gap));
    outgoingLight+=diffuseColor.rgb*receiver*occ*reflected*
      (vec3(.137,.167,.201)*platformLight+vec3(.073,.11,.17)*openSky*railSun.w);
    if(openSky>0. && receiver>0. && sunlit>0.){
      float inc=max(.07,abs(vSun.x));
      float distanceToWall=(railSize.x-vCar.x*sign(vSun.x))/inc;
      vec2 hit=vec2(cabinY,vCar.z)+vSun.yz*distanceToWall;
      float offset=abs(mod(hit.y-railBays.x+.5*railBays.y,railBays.y)-.5*railBays.y);
      float penumbra=.091+.047*distanceToWall;
      float pane=min(1.17,.5*railBays.y-2.*railBays.z-.053);
      float saloon=max(.5*railBays.y-offset-pane,abs(hit.x-1.277)-.42);
      float door=max(abs(offset-.5*railBays.z)-min(.25,.5*railBays.z-.11),abs(hit.x-1.25)-.44);
      float sash=min(saloon,door);
      float shaft=1.-smoothstep(-penumbra,penumbra,sash);
      shaft*=smoothstep(railPortal.w-.17,railPortal.w+.24,hit.x);
      shaft*=smoothstep(.08,.34,inc)*(1.-smoothstep(railSize.z-1.,railSize.z-.25,abs(hit.y)));
      // The diagonal web shades the projected patch, without modulating
      // the train's fluorescent lighting or its self-lit signs.
      if(railBridge.w>0.){
        float path=distanceToWall+(railBridge.w-railSize.x)/inc;
        float crossing=vRun.z+path*dot(railBridge.xy,railSun.xz);
        float chord=7.74*(1.-abs(fract(crossing/20.6)*2.-1.));
        float shade=1.-smoothstep(.10,1.12,abs(chord-vCar.y-path*vSun.y));
        shaft*=1.-.49*shade*smoothstep(0.,4.,crossing)*(1.-smoothstep(1232.,1236.,crossing));
      }
      float facing=max(0.,dot(localN,vSun));
      float energy=receiver*openSky*sunlit*railSun.w*occ;
      float floorBounce=1.-smoothstep(.36,1.,cabinY);
      // Broad secondary light along the sill and a dim return from the
      // polished aisle. The narrow direct patch remains in the sun's plane.
      float nearWindow=smoothstep(.05,1.0,vCar.x*sign(vSun.x));
      float lip=1.-smoothstep(.04,.37,abs(cabinY-.84));
      float cloth=1.-step(.5,abs(coat-3.));
      float glint=pow(max(0.,dot(bounce,vSun)),4.);
      float soft=smoothstep(.10,.41,inc)*(.24+.76*shaft);
      vec3 reflectedLight=diffuseColor.rgb*(.061*floorBounce+.092*reflected);
      reflectedLight+=(.065+.105*diffuseColor.rgb)*nearWindow*lip;
      reflectedLight+=vec3(.063)*glint*floorBounce*soft;
      vec3 sunlight=(diffuseColor.rgb+.068+.20*cloth)*(.16+.9*facing)+vec3(.15)*glint;
      outgoingLight+=railTint*energy*(reflectedLight+sunlight*shaft);
    }
  } else {
    float dust=1.0-smoothstep(-.50,-.10,cabinY);
    float under=1.0-.65*dust;
    float horizon=smoothstep(.04,.74,abs(localN.x));
    float skirt=.82+.18*smoothstep(-.24,.51,cabinY);
    outgoingLight=outgoingLight*under*skirt+diffuseColor.rgb*lumen*.65;
    // Gentle longitudinal reflection falloff and panel ribbing on unpainted metal.
    if(metalnessFactor>.5){
      outgoingLight*=mix(.93,.68,horizon);
      outgoingLight*=1.0+.059*cos(vCar.y*22.0)+.032*sin(11.0*vCar.z);
    }else if(coat>.5 && coat<1.5){
      outgoingLight*=.89+.055*sin(10.0*vCar.y+1.9*vCar.z);
    }
    if(coat>.5 && coat<2.5){
      // Large soft reflections of the station light channels on the enamel and
      // aluminium. Their parallax follows the car's longitudinal displacement.
      float ph=abs(bounce.x)+.19;
      float yHit=vCar.y+bounce.y*2.7/ph;
      float zHit=vCar.z+bounce.z*2.7/ph-railBays.w;
      float ledBand=1.0-smoothstep(.021,.22,abs(yHit-3.86));
      float trimBand=1.0-smoothstep(.12,1.19,abs(yHit-3.66));
      float pillar=1.0-smoothstep(.05,.19,abs(fract(zHit/5.4)-.5));
      float glaze=.165+pow(clamp(1.0-dot(localN,localEye),.0,1.0),3.0);
      vec3 specColor=mix(vec3(1.0),diffuseColor.rgb,.18)*vec3(.90,.963,1.0);
      float strength=clamp(.22+dot(totalDiffuse,vec3(.22,.56,.22))*1.08,.22,1.0);
      float trimSpark=1.0-smoothstep(.017,.115,abs(cabinY-2.126+.047*bounce.x));
      outgoingLight+=strength*glaze*(.092*trimBand+.32*ledBand+.18*trimSpark)*specColor*(1.0-.65*pillar);
      // Low-clearance car roofs carry flush service covers and their seals.
      if((railProfile==1.0||railProfile==2.0)&&vCar.y>railSize.w-.157&&abs(localN.y)>.52){
        float stripe=1.0-smoothstep(.776,.804,abs(vCar.x));
        float u=abs(vCar.x);
        float v=abs(mod(vCar.z+1.58,3.16)-1.58);
        float hatch=max(u-.68,v-1.19);
        float seam=1.0-smoothstep(.005,.023,abs(hatch));
        float zone=smoothstep(.63,.75,v)*(1.0-smoothstep(.88,1.04,v))*(1.0-smoothstep(.34,.51,u));
        float grille=zone*(.54+.36*cos(v*185.0));
        vec3 roof=mix(outgoingLight,vec3(dot(outgoingLight,vec3(.36,.53,.11))),.62);
        outgoingLight=mix(outgoingLight,roof*(.72-.31*seam-.33*grille+.085*step(hatch,.0)),stripe);
      }
    }
  }
`
const labels=`
  if(vRail.w>10.5 && gl_FrontFacing)discard;
  if(lumen>1.15) {
    outgoingLight=diffuseColor.rgb*1.22+totalSpecular*.047;
  } else if(lumen>.35) {
    outgoingLight=diffuseColor.rgb*.575+totalDiffuse*.14+totalSpecular*.11;
  } else if(lumen>.18) {
    outgoingLight=diffuseColor.rgb*.118+totalDiffuse*.282+totalSpecular*.065;
  } else if(lumen>.13) {
    // Body number on the outer face of the windscreen, viewed from the cab.
    if(vCar.z<.58-railSize.z && vCarEye.z>0.0) discard;
    if(railDarkText ? diffuseColor.r>.70 : diffuseColor.r<.13) discard;
    outgoingLight=railDarkText?vec3(.011,.009,.008):diffuseColor.rgb*.31+totalDiffuse*.53+totalSpecular*.27;
  } else {
    outgoingLight=diffuseColor.rgb*.78+totalDiffuse*.43+totalSpecular*.17;
  }
`
const glazing=`
  vec3 eye=normalize(vCarEye);
  vec3 n=normalize(vCarNormal);
  vec3 r=reflect(-eye,n);
  float graze=pow(1.0-abs(dot(n,eye)),3.0);
  vec3 camera=vCar+vCarEye;
  float outside=max(smoothstep(railSize.x-.06,railSize.x+.07,abs(camera.x)),smoothstep(railSize.z-.3,railSize.z,abs(camera.z)));
  bool windscreen=abs(n.z)>.6 && vCar.z<.63-railSize.z;
  float opacity=windscreen?.856:.604;
  float inside=windscreen?.026:.115;
  diffuseColor.a=clamp(mix(inside,opacity,outside)+graze*.40,0.0,.94);
  vec3 cold=vec3(.77,.895,1.0);
  vec3 reflection=(totalSpecular*.72+totalDiffuse*.235)*cold;
  float edge=abs(r.y);
  float lightline=1.0-smoothstep(.012,.132,abs(edge-.24));
  float repeatZ=vCar.z + r.z*.98/max(.19,abs(r.y)) - railBays.w;
  float panel=.27+.73*smoothstep(.038,.089,abs(fract(repeatZ/6.0)-.5));
  vec3 windowGlow=vec3(.010,.016,.023)+(.021+.059*lightline)*panel*cold;
  outgoingLight=reflection+mix(windowGlow*.38,windowGlow,outside)*(.39+.61*graze);
  // Light smears and slightly dusty glazing catch specular highlights.
  vec2 coord=vec2(vCar.z+vCar.x,vCar.y);
  vec4 scratches=texture2D(railNoise,coord*1.23);
  float smudges=texture2D(railNoise,coord*vec2(.08,.026)).r;
  float soil=max(0.0,scratches.b-.562)+smoothstep(.53,.92,smudges)*.17;
  outgoingLight+=soil*vec3(.064,.067,.068);
  diffuseColor.a+=soil*(windscreen?.023:.11);
  if(outside>.1){
    float sideHit=3.18/max(.09,abs(r.x));
    float wy=vCar.y+r.y*sideHit;
    float wz=vCar.z+r.z*sideHit-railBays.w;
    float columns=1.0-smoothstep(.046,.079,abs(fract(wz/5.71)-.5));
    float litSign=1.0-smoothstep(.12,.4,abs(wy-2.9));
    float lamp=1.0-smoothstep(.13,.28,abs(wy-4.31));
    float bars=.25+.75*smoothstep(.11,.28,fract(wz/4.2));
    float edgeSky=smoothstep(1.53,4.93,wy);
    float ambient=clamp(.39+length(totalSpecular)*2.83,.39,1.0);
    outgoingLight+=ambient*cold*(.042*columns+.043*litSign*bars+.23*lamp*bars+.018*edgeSky);
  } else if(!windscreen&&abs(n.x)>.66) {
    // Planar reflection of the opposite wall, seats, and real cabin strip lights.
    float toWall=(2.0*railSize.x-.138)/max(.015,abs(r.x));
    float h=vCar.y+toWall*r.y-railSize.y;
    float z=vCar.z+toWall*r.z;
    float aperture=abs(mod(z-railBays.x+.5*railBays.y,railBays.y)-.5*railBays.y);
    float seat=smoothstep(.31,.47,h)*smoothstep(-.92,-.72,-h)*smoothstep(railBays.z,railBays.z+.24,aperture);
    float glass=smoothstep(.8,.99,h)*smoothstep(-1.86,-1.56,-h);
    vec3 room=mix(vec3(.48,.43,.38),railSeat*.89,seat);
    room=mix(room,vec3(.04,.068,.077),glass);
    if(h>2.10){
      float x=vCar.x+r.x*(2.10-vCar.y+railSize.y)/max(.01,r.y);
      room+=vec3(1.15)*(1.0-smoothstep(.056,.114,abs(abs(x)-.56)));
    }
    float mullion=1.0-smoothstep(.022,.084,abs(aperture-railBays.z));
    float pillar=1.0-smoothstep(.055,.17,abs(aperture-railBays.z-.235));
    float doorPost=1.0-smoothstep(.019,.076,aperture);
    float rack=1.0-smoothstep(.019,.066,abs(h-1.714));
    float sill=1.0-smoothstep(.018,.067,abs(h-.867));
    room+=vec3(.27,.278,.284)*((mullion+pillar+doorPost)*glass+.65*(rack+sill));
    // Local trim has a second, much fainter return at the outer glass face.
    float second=1.0-smoothstep(.014,.081,abs(h-1.747));
    outgoingLight+=room*.55+vec3(.021,.028,.03)*second;
  } else if(windscreen) {
    // A very faint ghost from the dashboard glass only, below the horizon.
    float ghost=1.0-smoothstep(.08,.27,abs(vCar.y-railSize.y-.934));
    diffuseColor.a+=.03*ghost;
    outgoingLight+=ghost*vec3(.03,.085,.121);
    float zhit=(vCar.z+railSize.z+.85)/max(.33,abs(r.z));
    vec2 xy=vCar.xy+zhit*r.xy-vec2(0.,railSize.y);
    float consoleEdge=1.0-smoothstep(.008,.044,abs(xy.y-.922));
    float LCD=1.0-smoothstep(.05,.19,abs(abs(xy.x+.29)-.318));
    float boxEdge=1.0-smoothstep(.016,.048,abs(xy.x+.786));
    outgoingLight+=vec3(.014,.083,.119)*consoleEdge*LCD+vec3(.088,.08,.074)*boxEdge;
    diffuseColor.a+=.018*boxEdge;
  }
  if(windscreen&&outside>.5) {
    float ceramic=smoothstep(1.64,1.924,vHeight);
    outgoingLight*=mix(.88,.56,ceramic);
    diffuseColor.a=mix(diffuseColor.a,.94,ceramic);
  }
  if(vRail.w>12.5){
    // Printed privacy dots on the seat-end acrylic. Their pitch is in metres.
    vec2 p=vec2(abs(vCar.x),vHeight)*vec2(104.0,106.0);
    float aa=clamp(max(fwidth(p.x),fwidth(p.y)),.02,.8);
    p.x+=.5*mod(floor(p.y),2.0);
    float density=railProfile==4.0?.37:railProfile==3.0?.32:
      .46*(1.0-smoothstep(.34,.835,vHeight+.47*(abs(vCar.x)-.78)));
    float dots=1.0-smoothstep(max(.0,density-.55*aa),density+.55*aa,length(fract(p)-.5));
    dots=mix(dots,3.14*density*density,smoothstep(.25,.67,aa))*smoothstep(.0,.11,density);
    float lower=(1.0-smoothstep(.21,.407,vHeight))*.74;
    diffuseColor.a=clamp(.19+.69*dots+lower+graze*.15,.18,.95);
    outgoingLight=mix(outgoingLight,vec3(.75,.758,.72),clamp(.13+.80*dots+lower,.0,.96));
  }
`

export function makeCoatings(spec:TrainSpec,atlas:Texture,display:Texture) {
  const doors=new Vector2()
  const size=new Vector4(spec.width/2,spec.floor,spec.length/2,spec.height)
  const bays=new Vector4(spec.doors[0],spec.doors[1]-spec.doors[0],spec.doorWidth/2,0)
  const seat=new Color(spec.back)
  const cloth=spec.code==='G'?0:'MYS'.includes(spec.code)?1:'HCTI'.includes(spec.code)?2:3
  const profile=({G:1,M:2,H:3,E:4} as Record<string,number>)[spec.code]??0
  const benchLength=bays.y-spec.doorWidth-.222
  const pitch=benchLength/Math.max(1,Math.round(benchLength/.457))
  const motion=new Vector4()
  const windows={sun:new Vector4(),tint:new Color(),portal:new Vector4(0,0,-500,0),
    platform:new Vector4(0,0,500,0),bridge:new Vector4(0,0,0,0)}
  const depth=new MeshDepthMaterial()
  depth.customProgramCacheKey=()=> 'rail-depth'
  depth.onBeforeCompile=shader=>{
    shader.uniforms.railDoors={value:doors}
    shader.uniforms.railSize={value:size}
    shader.uniforms.railMotion={value:motion}
    shader.vertexShader=motionUniforms+shader.vertexShader.replace('#include <begin_vertex>',deformation)
  }
  const grain=makeGrain()
  const coatings:Coatings={
    body:new MeshStandardMaterial({vertexColors:true,side:DoubleSide}),
    glass:new MeshStandardMaterial({vertexColors:true,side:DoubleSide,transparent:true,depthWrite:false}),
    atlas:new MeshStandardMaterial({vertexColors:true,side:DoubleSide,map:atlas}),
    screen:new MeshStandardMaterial({vertexColors:true,side:DoubleSide,map:display})
  }
  for(const [key,m] of Object.entries(coatings)){
    m.name='Rolling stock / '+key
    m.forceSinglePass=true
    m.customProgramCacheKey=()=> 'rail-v4-'+key
    m.onBeforeCompile=shader=>{
      coveredColour(shader)
      shader.uniforms.railDoors={value:doors}
      shader.uniforms.railNoise={value:grain}
      shader.uniforms.railSize={value:size}
      shader.uniforms.railBays={value:bays}
      shader.uniforms.railSeat={value:seat}
      shader.uniforms.railCloth={value:cloth}
      shader.uniforms.railProfile={value:profile}
      shader.uniforms.railPitch={value:pitch}
      shader.uniforms.railMotion={value:motion}
      shader.uniforms.railDarkText={value:spec.code==='G'}
      if(key==='body'){
        shader.uniforms.railSun={value:windows.sun}
        shader.uniforms.railTint={value:windows.tint}
        shader.uniforms.railPortal={value:windows.portal}
        shader.uniforms.railPlatform={value:windows.platform}
        shader.uniforms.railBridge={value:windows.bridge}
        shader.vertexShader=windowProjection+shader.vertexShader
        shader.fragmentShader='uniform vec3 railTint;\n'+windowProjection+shader.fragmentShader
      }
      shader.vertexShader=motionUniforms+varyings+shader.vertexShader.replace('#include <begin_vertex>',deformation+`
        ${key==='body'?projectLight:''}
        vRail=railFinish/vec4(255.0,255.0,32.0,1.0);
        vCar=position;
        vCarNormal=normal;
        vCarEye=(cameraPosition-(modelMatrix*vec4(transformed,1.0)).xyz)*mat3(modelMatrix);
      `)
      // The 2 × 4 campaign grid occupies rows 512–2559 of the print atlas.
      // Switch slots in the vertex stage so the same geometry, print file and
      // mipmaps serve every car without repainting a 26 MiB canvas on each cut.
      if(key==='atlas')shader.vertexShader=shader.vertexShader.replace('#include <uv_vertex>',`
        #include <uv_vertex>
        vec2 card=vec2(vMapUv.x*2.0,(1.0-vMapUv.y)*6.5-1.0);
        if(card.y>0.0 && card.y<4.0){
          vec2 tile=floor(card);
          float slot=mod(tile.x+2.0*tile.y+railMotion.w,8.0);
          vec2 targetCard=vec2(mod(slot,2.0),floor(slot*.5));
          vMapUv+=(targetCard-tile)*vec2(.5,-1.0/6.5);
        }
      `)
      shader.fragmentShader=`
        uniform vec4 railSize;
        uniform vec4 railBays;
        uniform vec4 railMotion;
        uniform vec2 railDoors;
        uniform vec3 railSeat;
        uniform float railCloth;
        uniform float railProfile;
        uniform float railPitch;
        uniform bool railDarkText;
        uniform sampler2D railNoise;
      `+varyings+shader.fragmentShader
        .replace('#include <roughnessmap_fragment>',key==='body'?textureLayer:`
          float roughnessFactor=vRail.x;
          float metalnessFactor=vRail.y;
          float lumen=vRail.z;
          float vHeight=vCar.y-railSize.y;
          float deckGlow=0.0;
        `)
        .replace('#include <metalnessmap_fragment>','')
        .replace('#include <opaque_fragment>',(key==='body'?shading:key==='glass'?glazing:labels)+'\n#include <opaque_fragment>')
    }
  }
  return {coatings,doors,bays,motion,depth,windows,dispose:()=>{
    depth.dispose()
    grain.dispose()
    atlas.dispose()
    display.dispose()
    for(const m of Object.values(coatings))m.dispose()
  }}
}
