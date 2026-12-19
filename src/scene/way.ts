import * as T from 'three'
import {Batch,PI,random,tint,type ProfilePoint} from './geometry.ts'
import {canvasMap,latin,type Surfaces} from './materials.ts'
import {clamp,smoothstep} from '../lines.ts'
import {Course} from '../course.ts'
import {spans,onTruss} from './bridges.ts'

const offset=(x:number)=>()=>x
export function gapAt(c:Course,d:number){
  const s=c.nearest(d)
  if(s.side<0)return 3.86
  const width=clamp(s.width||8,7.4,11.4)
  return 3.86+(width-.92)*(1-smoothstep(s.half,s.half+85,Math.abs(d-s.d)))
}
export function isTube(c:Course,d:number){
  return ['E','Z','N','F','Y','I'].includes(c.line.code) || (c.line.code!=='G'&&Math.floor(c.before(d).d/1000)%4===2)
}
export function proportions(c:Course){
  const small=c.line.code==='E',older=c.line.code==='G'
  return {roof:small?4.45:older?4.78:5.48,side:small?2.38:2.66,tubeR:small?2.44:2.83,cy:small?1.87:2.2}
}
const interval=(a:number,b:number,step:number,fn:(d:number,i:number)=>void,off=0)=>{
  for(let i=Math.ceil((a-off)/step);i*step+off<b-1e-5;i++)fn(i*step+off,i)
}
function plate(kit:Surfaces,key:string,text:string,dark=false){
  if(!kit.has(key))kit.sign(key,canvasMap(256,128,(ctx,w,h)=>{
    ctx.fillStyle=dark?'#121c25':'#e0dfd3';ctx.fillRect(0,0,w,h)
    ctx.fillStyle=dark?'#fcab33':'#20242b';ctx.textAlign='center';ctx.textBaseline='middle'
    ctx.font='800 88px '+latin;ctx.fillText(text,w/2,h*.53,w*.94)
  }),dark?.87:.57)
  return key
}
function rails(b:Batch,a:number,z:number,second:boolean){
  const c=b.course,t=c.line.train
  const x0=second?(d:number)=>gapAt(c,d):offset(0)
  const g=(t.gauge+.067)/2
  const m=c.nearest((a+z)/2)
  const ground=!c.tunnel((a+z)*.5)
  const bridge=ground&&c.line.code==='T'&&onTruss(c,(a+z)/2)
  const stone=ground&&c.line.code!=='G'&&!bridge
  const width=1.82
  const pat=(d:number)=>ground?1:.54+.12*Math.cos(d*.83)**2
  if(bridge){
    // The open deck shows dark steel stringers and a narrow grated walk.
    for(const side of [-1,1]){
      const q=g*side
      b.sweep('paint',a,z,[[q-.17,-.57],[q-.17,-.29],[q+.17,-.29],[q+.17,-.57]],0x633e2e,1,2.4,x0)
      const guard=q-side*.216
      b.sweep('grime',a,z,[[guard-.055,-.149],[guard-.053,-.048],[guard+.045,-.048],[guard+.047,-.149]],0x995a35,.71,2.6,x0)
      b.sweep('steel',a,z,[[guard-.045,-.044],[guard+.037,-.044]],0x886045,1,2.6,x0)
    }
    b.sweep('grime',a,z,[[-.23,-.124],[.23,-.124]],0x9d8171,.91,2.3,x0)
    interval(a,z,1.25,d=>b.box('steel',d,x0(d),-.118,.466,.015,.023,0x4d413c))
  }else b.sweep(stone?'stone':'bed',a,z,[[-width,-.32,.2],[-1.34,-.274,.64],[-1,-.264],[-.5,-.29],[0,-.28],[1.1,-.275],[1.5,-.28,.55],[width,-.32,.2]],stone?0xada9a5:0x9d9b99,stone?1.35:2.4,2.5,x0,pat)
  if(!bridge)b.sweep('rubber',a,z,[[-1.77,-.42],[1.77,-.42]],0x252226,1,3,x0)
  for(const s of [-1,1]){
    const x=g*s
    b.sweep('grime',a,z,[[x-.07,-.15,.4],[x-.068,-.132],[x-.012,-.112],[x-.011,-.052],[x-.035,-.044],[x-.033,-.013],[x+.032,-.013],[x+.035,-.044],[x+.011,-.052],[x+.012,-.112],[x+.071,-.132],[x+.07,-.15,.4]],0xa88570,.65,2.2,x0)
    b.sweep('chrome',a,z,[[x-.034,-.02,.55],[x-.032,-.004],[x-.02,0],[x+.022,0],[x+.033,-.004],[x+.034,-.02,.52]],0xeceef2,1,2,x0)
    b.sweep('rubber',a,z,[[x-.135,-.194,.25],[x,-.195,.06],[x+.135,-.194,.25]],0x392c22,1,2,x0)
  }
  if(c.line.code==='E'){
    b.sweep('steel',a,z,[[-.18,-.095],[-.145,-.074],[.145,-.074],[.18,-.095]],0xa9a8a1,1,2,x0)
  }
  const rng=random(Math.round(a*112))
  interval(a,z,.625,d=>{
    const x=x0(d)
    b.box('sleeper',d,x,-.212,2.26,.124,.216,tint(bridge?0x553d32:ground?0x716862:0x544f4a,.53+rng()*.51))
    if(second)return
    for(const side of [-1,1]){
      b.box('steel',d,x+side*g,-.144,.266,.018,.151,0x50382b)
      for(const clip of [-1,1]){
        b.box('base',d,x+side*g+clip*.092,-.119,.05,.044,.075,0x594336,0,.14)
      }
    }
  })
  if(t.wire){
    const h=t.wire
    // From below, integrate the upper support first so the nearer, thinner
    // contact wire doesn't hide the backing at fractional pixel coverage.
    b.sweep('steel',a,z,[[-.035,h+.045],[-.035,h+.13],[.035,h+.13],[.035,h+.045]],0x75756e,1,2,x0,undefined,'wire')
    b.sweep('steel',a,z,[[-.019,h-.013,.64],[-.012,h+.02],[.012,h+.02],[.019,h-.013,.64]],0x958679,1,2,x0,undefined,'wire')
    interval(a,z,7.5,d=>{
      const x=x0(d),top=proportions(c).roof
      b.box('steel',d,x,h+.141,.23,.055,.126,0xa8acac)
      if(c.tunnel(d)||Math.abs(d-m.d)<=m.half){
        b.box('steel',d,x,(top+h)/2,.053,top-h-.2,.05,0x515357)
        b.pole('base',d,x,h+.26,.077,.16,0x968c6e)
        b.box('steel',d,x,top-.17,1.75,.087,.08,0x7b7d7c)
      }
    },.23)
  }else{
    const side=m.side>0?-1:1
    const x=1.15*side
    b.sweep('rubber',a,z,[[x-.085,.064],[x-.087,.177],[x+.085,.177],[x+.085,.064]],0x77654e,1,2,x0)
    b.sweep('steel',a,z,[[x-.055,.085],[x-.055,.117],[x+.055,.117],[x+.055,.085]],0x847661,1,2,x0)
    interval(a,z,2.5,d=>{
      b.box('base',d,x0(d)+x,.006,.115,.29,.09,0x4c3c36)
      b.box('base',d,x0(d)+x,.195,.18,.02,.063,0x423c34)
    })
  }
}
function tunnel(b:Batch,a:number,z:number,tube:boolean){
  const c=b.course,dim=proportions(c),r=dim.tubeR,cy=dim.cy
  const h=dim.roof,wall=tube?r:dim.side
  const other=(d:number)=>gapAt(c,d)
  // Continue each alternating wall fitting's diffuse pool beyond the four
  // nearby point lights. Only the static response of the lining is baked.
  const pow=(d:number,x:number,y:number)=>{
    const lit=.5-.5*Math.sign(x)*Math.cos((d-1.25)*PI/7.5)
    const height=y-(tube?cy+.67:2.85)
    const falloff=1/(1+.63*height*height)
    return (.29+(.86+1.88*falloff)*lit*lit*lit)*(.48+.45*Math.min(1,y/1.2))*(.95+.05*Math.sin(d*.24))
  }
  // Close the structure under both tracks, including the centre service path
  // where tracks diverge to wrap around island platforms.
  b.sweep('bed',a,z,[[-wall-.4,-.39],[tube?wall+.2:wall+17,-.39]],0x474444,2.6)
  if(tube){
    const profile:ProfilePoint[]=[]
    for(let i=0;i<=28;i++){
      const t=-.34*PI+i/28*PI*1.68
      profile.push([r*Math.cos(t),cy+r*Math.sin(t)])
    }
    b.sweep('liner',a,z,profile,0xadafb5,2.4,1.6,undefined,pow)
    interval(a,z,1.25,(d,j)=>{
      let prev=b.coord(d,r*Math.cos(-.33*PI),cy+r*Math.sin(-.33*PI))
      for(let i=1;i<=16;i++){
        const theta=(-.33+i/16*1.66)*PI
        const next=b.coord(d,r*Math.cos(theta),cy+r*Math.sin(theta))
        b.rod('rubber',prev,next,j%6===0?.04:.017,0x302d2a)
        if(i%2===0&&j%3===0)b.box('steel',d,(r-.04)*Math.cos(theta),cy+(r-.04)*Math.sin(theta),.095,.08,.16,0x625b52)
        prev=next
      }
    })
  }else{
    b.sweep('cement',a,z,[[-wall,-.3,.36],[-wall,.1],[-wall,2.85],[-wall,h-.59],[-wall+.32,h-.25]],0x90969c,2.55,1.5,undefined,pow)
    b.sweep('cement',a,z,[[wall-.32,h-.25],[wall,h-.59],[wall,2.85],[wall,.1],[wall,-.3,.36]],0x90969c,2.55,1.5,other,pow)
    b.sweep('liner',a,z,[[-wall+.25,h-.22,.57],[1.94,h],[wall+15,h+.55,.56]],0x868178,2.55,2.25,undefined,pow)
    b.sweep('liner',a,z,[[-2.3,h-.015,.57],[wall-.24,h-.21,.57]],0x766e62,2.55,2.25,other,pow)
    b.sweep('bed',a,z,[[.75,-.355],[wall+1,-.355]],0x575450,3.4)
    interval(a,z,4.4,(d,i)=>{
      const x=other(d)/2
      if(x>1.83){
        b.box('column',d,x,h/2-.27,.28,h+.22,.26,0x494746)
        b.box('base',d,x,h-.39,.56,.26,.42,0x5a5149)
        if(i%4===1)b.box('paint',d,x,.81,.306,.116,.274,0xbaa266)
        b.box('base',d,x,h-.24,other(d)+wall*2,.23,.24,0x443e38)
      }
    })
  }
  const intervalX=(s:number,d:number)=>s*(wall-(tube?.36:.04))+(s===1&&!tube?other(d):0)
  for(const side of [-1,1]){
    const shift=(d:number)=>intervalX(side,d)
    const w=.41*side
    b.sweep('cement',a,z,[[-w,-.29,.45],[-w,.06],[w*.95,.06,.2]],0x77736d,1.8,2.6,shift,pow)
    for(let i=0;i<8;i++){
      const y=.43+i*.124+(i>4?.44:0)
      const x=-side*(.15+(i%2)*.035)
      const rr=i===5?.062:.041
      b.sweep(i>4?'steel':'rubber',a,z,[[x-rr,y],[x-rr*.65,y+rr],[x+rr*.63,y+rr],[x+rr,y],[x+rr*.55,y-rr],[x-rr*.64,y-rr],[x-rr,y]],i===7?0x633326:i>4?0x595354:0x26272c,1,3.25,shift)
    }
    interval(a,z,2.5,(d,i)=>{
      const x=shift(d)
      b.box('steel',d,x-side*.055,1.14,.085,1.72,.058,0x5c564c)
      for(const y of [.35,1.41,1.96])b.box('steel',d,x-side*.13,y,.34,.05,.061,0x6d635a)
      if(i%8===4){
        b.box('paint',d,x-side*.201,1.05,.22,.55,.46,0x7a2921)
        b.box('dim',d,x-side*.32,1.22,.03,.06,.31,0xd3c7ad)
      }
    })
  }
  interval(a,z,7.5,(d,i)=>{
    const s=i%2===0?-1:1
    const y=tube?cy+.67:2.85
    const x=intervalX(s,d)-s*.135
    b.box('steel',d,x,y,.143,.21,1.64,0x54544f)
    b.box('lamp',d,x-s*.09,y,.058,.084,1.45,tint(i%9===0?0xffc85c:0xc3e5ff,1.43))
    b.box('base',d,x-s*.09,y,.07,.12,.022,0x6d7275)
    if(i%2===0)b.box('dim',d,-1.73,.09,.085,.1,.14,0xffdab1)
  },1.25)
  interval(a,z,50,(d)=>{
    const x=intervalX(-1,d)+.34
    const km=Math.floor(c.chainage(d)/100)
    const key=plate(b.kit,'km'+km,(km/10).toFixed(1))
    b.ownSign(key)
    b.box('paint',d,x,1.83,.38,.22,.045,0x433f39)
    b.face(key,d-.026,x,1.83,.35,.185,0)
  })
  interval(a,z,137.5,d=>{
    const x=1.8
    b.box('rubber',d,x,1.56,.21,.63,.125,0x151719)
    b.box('steel',d,x,.68,.055,1.6,.051,0x635e5d)
    b.box('light',d-.077,x,1.72,.086,.086,.036,new T.Color(.025,2.52,1.16))
    b.box('base',d-.077,x,1.49,.084,.084,.036,0x422d28)
  },42)
}
function viaduct(b:Batch,a:number,z:number){
  const c=b.course
  if(c.line.code==='T'&&onTruss(c,(a+z)/2)){
    const width=gapAt(c,(a+z)/2)
    for(const [x,s] of [[-2.42,-1],[width+2.42,1]]){
      b.sweep('steel',a,z,[[x-.52,-.24],[x-.52,-.14],[x+.52,-.14],[x+.52,-.24]],0x8c8984,1)
      b.sweep('paint',a,z,[[x-.43,-.84],[x-.43,-.44],[x+.43,-.44],[x+.43,-.84]],0x828c90,1)
      for(const y of [.32,.7,.99]){
        b.sweep('steel',a,z,[[x+s*.12,y-.014],[x+s*.12,y+.014],[x+s*.164,y+.014],[x+s*.164,y-.014]],0x83888a,.72)
      }
      interval(a,z,2.5,d=>b.box('steel',d,x+s*.131,.431,.051,1.167,.06,0x979fa2))
      interval(a,z,.89,d=>b.box('rubber',d,x,-.13,1.04,.018,.015,0x474342))
    }
    b.sweep('grime',a,z,[[1.47,-.22],[1.47,-.12],[width-1.47,-.12],[width-1.47,-.22]],0x938777,1.18)
    interval(a,z,2.575,d=>b.box('paint',d,width*.5,-.613,width+5.84,.569,.244,0x778489))
    return
  }
  // From an open portal the rails climb through a concrete cutting before
  // reaching viaduct level. Follow the modelled ground instead of the camera.
  const banks=Math.max(1,Math.ceil((z-a)/4))
  for(let n=0;n<banks;n++){
    const start=a+n*(z-a)/banks,end=a+(n+1)*(z-a)/banks
    const d=(start+end)*.5,span=end-start+.09,p=c.frame(d)
    const upper=c.surfaceLevel(d)-p.y
    const river=c.track.water?.some(([q,r])=>d>q-10&&d<r+10)
    for(const s of [-1,1]){
      const x=s<0?-2.83:gapAt(c,d)+2.83
      if(upper>-.8){
        b.box('cement',d,x,(upper-.8)*.5,.38,upper+1.6,span,0xa09f99)
        b.box('column',d,x,upper+.45,.46,.78,span,0x959599)
        b.box('steel',d,x,upper+.89,.44,.09,span,0x52565a)
        b.box('column',d,x-s*.22,(upper+.78)*.5,.084,upper+.91,.087,0x514e48)
      }
      if(!river){
        b.box('base',d,x+s*12.54,upper-.32,25,.53,span+1.31,0x696c67)
        b.box('base',d,x+s*2.4,upper-.08,4,.12,span+.25,0x777976)
      }
    }
  }
  b.sweep('cement',a,z,[[-2.72,-1.33],[-2.72,-.35],[-2.6,-.35],[2.52,-.35],[2.52,-1.33]],0xacaaa2,2)
  b.sweep('cement',a,z,[[-2.52,-1.33],[-2.52,-.35],[2.72,-.35],[2.72,-1.33]],0xacaaa2,2,3.2,d=>gapAt(c,d))
  for(const side of [-1,1]){
    const edge=side*2.48
    const x0=side===-1?offset(0):(d:number)=>gapAt(c,d)
    b.sweep('cement',a,z,[[edge,-.4,.7],[edge,.83],[edge+side*.23,.83],[edge+side*.23,-.4]],0xdadbd7,2,2.5,x0)
    for(const y of [1.02,1.23])b.sweep('steel',a,z,[[edge,y-.03],[edge,y+.03],[edge+.04,y+.03]],0xbec6c6,1,2,x0)
    interval(a,z,2.4,d=>b.box('steel',d,x0(d)+edge,1.02,.05,.5,.05,0x6b7073))
  }
  interval(a,z,30,d=>{
    if(c.line.code==='T'&&c.track.water?.some(([u,v])=>v-u>400&&Math.abs((u+v)*.5-d)<529))return
    const h=6.5
    for(const x of [-2.29,gapAt(c,d)+2.29]){
      b.box('steel',d,x,h*.5,.18,h,.18,0x737778)
      b.box('base',d,x,.45,.33,.92,.33,0x999a91)
    }
    b.box('steel',d,gapAt(c,d)/2,h-.18,gapAt(c,d)+4.86,.31,.21,0x777f83)
    for(const x of [0,gapAt(c,d)]){
      b.box('rubber',d,x,5.42,.039,1.66,.039,0x474b47)
      b.pole('paint',d,x,5.9,.09,.42,0xada99f)
    }
  },2)
}
function portal(b:Batch,d:number,narrow:boolean){
  const c=b.course,{roof,side,tubeR,cy}=proportions(c)
  const other=gapAt(c,d)
  const h=narrow?tubeR+cy-.16:roof-.19
  const wall=narrow?tubeR-.1:side
  for(const x of [-wall-.45,wall+other+.45]){
    b.box('cement',d,x,h/2,.96,h+1,.55,0x88827d)
    b.box('rubber',d,x,h*.5,1.04,h-1.3,.57,0x333847)
  }
  if(narrow)b.box('liner',d,other,h/2,Math.max(.1,other),h+1,.45,0x7a736e)
  b.box('cement',d,other/2,h+.85,other+2*wall+4.5,1.78,.7,0x7a7c78)
  b.box('steel',d,other/2,h-.11,other+2*wall,.15,.18,0x403732)
  for(const side of [-1,1]){
    const x=side<0?-1.82:1.81
    b.box('dim',d-.4,x,.54,.13,.22,.04,0xffbd42)
  }
}
export function trackSection(c:Course,kit:Surfaces,a:number,z:number){
  const b=new Batch(c,kit,'Track '+Math.round(a))
  const split:number[]=[a,z]
  const transitions:number[]=[]
  if(c.line.code==='T')for(const span of spans(c))if(span.truss)for(const d of [span.a,span.b])if(d>a&&d<z)split.push(d)
  for(const st of c.stations){
    if(st.d-st.half>=z||st.d+st.half<=a)continue
    for(const d of [st.d-st.half,st.d+st.half])if(d>a&&d<z)split.push(d)
  }
  for(let i=1;i<c.track.zones.length;i++){
    const d=c.track.zones[i][0]
    if(d>a&&d<z&&c.track.zones[i-1][1]!==c.track.zones[i][1]){
      split.push(d);transitions.push(d)
    }
  }
  split.sort((x,y)=>x-y)
  for(let j=0;j<split.length-1;j++){
    const start=split[j],end=split[j+1],mid=(start+end)/2
    if(end-start<.02)continue
    const st=c.nearest(mid),inPlatform=Math.abs(st.d-mid)<st.half
    const underground=c.tunnel(mid)
    const tube=isTube(c,mid)
    rails(b,start,end,false)
    if((!underground||!tube||inPlatform)&&!(inPlatform&&st.layout==='stacked'))rails(b,start,end,true)
    if(!inPlatform){
      if(underground)tunnel(b,start,end,tube)
      else viaduct(b,start,end)
    }
  }
  for(const d of transitions)portal(b,d,isTube(c,d))
  return b.finish()
}
export function gateOfTunnel(b:Batch,d:number){
  if(b.course.tunnel(d))portal(b,d,isTube(b.course,d))
}
