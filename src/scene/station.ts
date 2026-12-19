import * as T from 'three'
import {Batch,HALF,PI,tint,random,type ProfilePoint} from './geometry.ts'
import {type Course,type Platform} from '../course.ts'
import {furnitureBays,type Fixture} from '../walking.ts'
import {gapAt,gateOfTunnel,proportions} from './way.ts'
import {type Network,clamp} from '../lines.ts'
import type {Surfaces} from './materials.ts'
import {signs,type BoardService} from './signs.ts'
import {stationStyle} from './finishes.ts'

const themes:Record<string,[number,number,number,number]>={
 // tile, trim, lower dado, ceiling
 G:[0xfcefd9,0xffb127,0x5d5954,0xa59f94],M:[0xf3f1ec,0xe32c30,0x7e8285,0xa2aaa9],
 Mb:[0xfff4db,0xce282e,0x8c7e74,0x9e9690],H:[0xe5ebec,0xafbac5,0x61707c,0x738494],
 T:[0xd0e0de,0x1a9dd2,0x486578,0xb8c3c3],C:[0xe7ebd0,0x229d82,0x526b5a,0x99a39d],
 Y:[0xf8efde,0xd9ac60,0x88644c,0xbab5ab],Z:[0xe9e6eb,0x9184cb,0x544967,0x797a8b],
 N:[0xdceae1,0x1aacb5,0x5e7979,0xa8b8b8],F:[0xf4dfc1,0xc88d56,0x775040,0x987e65],
 A:[0xf5e1d5,0xe26560,0x945643,0xa19d95],I:[0xe5eaf0,0x3b77b7,0x364965,0x858d95],
 S:[0xe3eacc,0x96ba48,0x52635c,0x838b88],E:[0xe9ded6,0xb44878,0x574c58,0x777682]
}
const landmarks:Record<string,number[]>={
  E23:[0x474747,0xb64778,0x121319,0x39393e],
  E06:[0xc1cbc5,0x84bd81,0x385950,0x7d9389],
  E28:[0xc9cbca,0x96374c,0x525957,0x565858],
  G19:[0xe2ca99,0x9b251e,0x4a2721,0x634e42],
  G16:[0xdec9b4,0xb75c32,0x504e44,0x817a6a],
  G15:[0xc1ac99,0xd39b32,0x55352b,0x84796b],
  G11:[0xfcecd2,0xb28a54,0x5b3f2d,0x8c7252],
  G10:[0xffe1b9,0xc77f33,0x635445,0xf3dfbf],
  G09:[0x141618,0xf49523,0x11171b,0x242528],
  G02:[0xcba780,0xa08255,0x473628,0x766457],
  M17:[0xf2dccc,0xb1332e,0x743b33,0xb2a192],
  F16:[0xdbd3c9,0x955a34,0x554838,0x948e85],
  T09:[0xcdd7d9,0x1f94c1,0x475667,0x848890],
  A18:[0xe8d6c8,0xa73b36,0x46201b,0x785c51]
}
export class Station {
  batch:Batch
  slideA:Batch
  slideB:Batch
  steps:Batch
  st:Platform
  labels:ReturnType<typeof signs>
  private readonly side:number
  private readonly t:Course['line']['train']
  private readonly a:number
  private readonly z:number
  private readonly gap:number
  private readonly edge:number
  private readonly floor:number
  private readonly y:number
  private readonly wall:number
  private readonly farWall:number
  private readonly c:Course
  private readonly palette:number[]
  private readonly luxury:boolean
  private readonly historic:boolean
  private readonly shibuya:boolean
  private readonly stacked:boolean
  private readonly elevated:boolean
  private readonly metal:boolean
  private readonly finish:ReturnType<typeof stationStyle>['wall']
  private readonly seed:number
  private readonly group:T.Group
  private last=0
  private lastOpposite=0
  private opposite?:[Batch,Batch,Batch]
  readonly fixtures?:Fixture[]
  private jobs:(()=>void)[]=[]
  constructor(c:Course,kit:Surfaces,st:Platform,net:Network,scene:T.Scene,renderer?:T.WebGLRenderer,run?:BoardService,walkable=false,otherNumber?:string){
    this.st=st;this.c=c;this.t=c.line.train
    this.a=st.d-st.half;this.z=st.d+st.half
    this.side=st.side
    this.seed=st.i*23+c.line.code.charCodeAt(0)*31
    this.palette=landmarks[st.stop.code]??themes[c.line.code]
    this.stacked=st.layout==='stacked'
    const style=stationStyle(c.line.code,st)
    this.luxury=style.luxury;this.historic=style.historic;this.shibuya=style.shibuya
    this.finish=style.wall
    this.elevated=st.outside
    this.metal=style.metal
    this.gap=gapAt(c,st.d)
    this.edge=st.edge
    this.floor=this.t.floor-.026
    this.y=proportions(c).roof+(this.luxury?.46:.18)+(this.shibuya?1.25:0)
    this.wall=st.side===1?-2.48:-this.edge-clamp(st.width||5.3,4.1,7.7)
    this.farWall=this.stacked?(st.side>0?this.gap-this.edge:2.45):this.gap-this.wall
    this.batch=new Batch(c,kit,'Station / '+st.stop.name)
    this.slideA=new Batch(c,kit,'Screen doors A');this.slideB=new Batch(c,kit,'Screen doors B')
    this.steps=new Batch(c,kit,'Gap fillers')
    if(walkable){
      this.fixtures=[]
      if(!this.stacked)this.opposite=[new Batch(c,kit,'Opposite A'),new Batch(c,kit,'Opposite B'),new Batch(c,kit,'Opposite plates')]
    }
    // Stations can switch from porcelain to glazed tile. Decode the three
    // PBR channels on separate frames instead of making the first platform
    // draw upload them along with all the new vertex buffers.
    if(renderer){
      const finish=kit.material(this.finish)
      if(finish instanceof T.MeshStandardMaterial){
        for(const source of [finish.map,finish.normalMap,finish.roughnessMap])
          if(source)this.jobs.push(()=>renderer.initTexture(source))
      }
      const decorative=st.stop.code==='G09'?['street-print','jade-post']:st.stop.code==='G10'?['ochre-post']:[]
      for(const key of decorative)this.jobs.push(()=>renderer.initTexture(kit.material(key).map!))
    }
    const sheets:(()=>string)[]=[]
    this.labels=signs(kit,c,st,net,sheets,run,walkable,otherNumber)
    this.group=new T.Group()
    this.group.name=st.stop.name
    // Canvas text, texture transfer and modelling run in separate frames,
    // well ahead of the platform. Nothing partial enters the visible scene.
    for(const paint of sheets){
      let key:string
      this.jobs.push(()=>{key=paint()})
      if(renderer)this.jobs.push(()=>renderer.initTexture(kit.material(key).map!))
    }
    this.jobs.push(()=>this.platform(),()=>this.platformDoors(),()=>this.furniture(),
      ()=>this.canopy(),()=>this.ends())
    for(const b of [this.batch,this.slideA,this.slideB,this.steps,...this.opposite??[]])
      this.jobs.push(()=>this.group.add(b.finish().group))
    this.jobs.push(()=>scene.add(this.group))
    if(!renderer)this.prepare(true)
  }
  get pending(){return this.jobs.length>0}
  prepare(immediate=false){
    do{this.jobs.shift()?.()}while(immediate&&this.jobs.length)
  }
  private platform(){
    const {batch:b,a,z,wall,farWall,side,gap,y,floor:f,st,edge:e}=this
    const [tiles,trim,dark]=this.palette
    const ginza=st.stop.code==='G09',kyobashi=st.stop.code==='G10'
    const stripHeight=this.stripHeight-f
    const accent=ginza||kyobashi||st.stop.code==='E28'
    const luminous=(d:number)=>{
      const pool=Math.cos((d-st.d)*Math.PI/5.6)**2
      return (.81+.45*pool)*(accent?1.32:1)
    }
    const apron=(left:number,right:number)=>{
      b.sweep('cement',a,z,[[left,-.39,.17],[left,.37,.38],[left+.135,f-.15,.54],[right-.135,f-.15,.54],[right,.37,.38],[right,-.39,.17]],0xa4a39d,2)
      const inward=left===wall?-1:1
      b.sweep('granite',a,z,[[left,f-.16,.55],[left,f],[left+.31,f,.9],[left+1.05,f,1.28],[(left+right)/2,f,1.1],[right-.45,f],[right,f],[right,f-.16,.38]],
        0xe0ebf4,2.12,1.55,undefined,luminous,{
          edge:inward<0?right:left,inward,centre:st.d,width:side>0?right-left:0,
          height:ginza||kyobashi?-stripHeight:stripHeight
        })
      for(const x of [left+.3,right-.3]){
        b.sweep('paint',a,z,[[x-.025,f+.003],[x+.025,f+.003]],0xebe7d6)
      }
      for(const s of [-1,1]){
        const x=s<0?left:right
        if((x===wall||x===farWall)&&side<0)continue
        const mark=x-s*.64
        b.sweep('bumps',a,z,[[mark-.152,f+.014],[mark+.152,f+.014]],0xffffff,.304,2)
        const x2=mark-s*.23
        b.sweep('ribs',a,z,[[x2-.068,f+.011],[x2+.068,f+.011]],0xffffff,.29,2)
        const strip=x-s*.042
        b.sweep('base',a,z,[[strip-.034,f+.005],[strip+.034,f+.005]],0xe3e1d6)
        b.sweep('steel',a,z,[[x+s*.01,.72],[x+s*.01,.77]],0xb3bcc5)
        for(let d=a+.3;d<z-.3;d+=.75){
          b.box('rubber',d,x-s*.13,f+.012,.18,.012,.055,0x292f31)
        }
      }
      if(left===wall||right===farWall){
        const x=left===wall?left+1.45:right-1.45
        b.sweep('ribs',a,z,[[x-.15,f+.009],[x+.15,f+.009]],0xfbd484,.3)
      }
    }
    if(side>0)apron(e,gap-e)
    else {apron(wall,-e);if(!this.stacked)apron(gap+e,farWall)}
    b.sweep('bed',a,z,[[wall,-.41],[farWall,-.41]],0x4f4e4c,2.8)
    const wallMat=this.finish
    for(const [x,sign] of [[wall,1],[farWall,-1]]){
      const high=this.elevated?(this.shibuya?1.68:f+1.63):y
      const finish=landmarks[st.stop.code]?tiles:this.luxury?0xb8c1ce:tiles
      b.sweep(wallMat,a,z,[[x,-.36,.19],[x,.86,.52],[x,1.36,.83],[x,2.7,1.19],[x,high,.53]],finish,b.kit.tile[wallMat],1.6,undefined,luminous)
      const bands=ginza?[[.89,.2,dark],[3.91,.255,trim],[3.73,.052,0x908a7c]]:
        kyobashi?[[f+.11,.22,dark],[3.53,.17,0x795d41],[3.76,.27,0xb6a28a]]:[[f+.11,.22,dark],[f+.48,.056,trim],[3.34,.11,trim],[3.5,.03,dark]]
      if(kyobashi)b.sweep('strip',a,z,[[x+.037*sign,3.35],[x+.037*sign,3.53]],0xffb260)
      for(const [height,size,color] of bands){
        if(height<high)b.sweep('paint',a,z,[[x+.022*sign,height-size/2],[x+.022*sign,height+size/2]],color)
      }
      if(this.elevated){
        b.sweep('steel',a,z,[[x,high-.03],[x,high+.065]],0x777f86)
        if(this.shibuya)b.sweep('glass',a,z,[[x,high],[x,5.9]],0xabcfe7)
      }
      const facing=sign*HALF
      // Count the boards that actually exist. A route map, exit or name
      // sign must not consume an advert slot. Opposite walls start two
      // campaigns apart, so the four faces of each pair show all four prints.
      let campaign=(this.seed+(sign===1?0:2))%4,openBays=0
      const posters=(d:number,h:number,inset:number)=>{
        for(const dz of [-.84,.84]){
          b.box('steel',d+dz,x+inset*sign,h,.105,1.59,1.59,0x565d64)
          b.face('ad'+campaign,d+dz,x+(inset+.062)*sign,h,1.47,1.47,facing,tint(0xffffff,.69))
          campaign=(campaign+1)%4
        }
      }
      let index=0
      for(let d=st.d-Math.floor((st.half-3)/4.7)*4.7;d<z-2.06;d+=4.7,index++){
        const isLabel=Math.abs(d-st.d)<1||index%3===1
        if(ginza){
          // A continuous charcoal wall, silver street scenes and discreet
          // joints. Alternating name boards, art and commercial panels.
          const bay=index%6
          if((bay===0||bay===3)&&d+6.74<z){
            b.face('street-print',d+2.35,x+.038*sign,2.26,9.29,2.91,facing)
            b.face('glass',d+2.35,x+.043*sign,2.26,9.29,2.91,facing,0x485667)
          }else if(bay===2||Math.abs(d-st.d)<1||d+2.52>z){
            b.box('steel',d,x+.08*sign,2.48,.127,.846,3.82,0x44494d)
            b.face(this.labels.name,d,x+.151*sign,2.48,3.74,.775,facing)
          }else if(bay===5){
            posters(d,2.48,.068)
          }
          for(const dz of [-.026,2.32])b.box('base',d+dz,x+.047*sign,2.23,.016,3.02,.018,0x18191a)
          continue
        }
        if(!this.elevated){
          const h=2.49
          if(isLabel){
            b.box('steel',d,x+.073*sign,h,.126,.861,3.96,0x333c44)
            b.face(this.labels.name,d,x+.145*sign,h,3.83,.8,facing)
          }else if(index%5===2&&side<0){
            b.box('paint',d,x+.113*sign,h,.2,1.25,4.64,0x32353d)
            b.face(this.labels.map,d,x+.227*sign,h,4.53,1.13,facing)
          }else{
            posters(d,h,.061)
          }
          b.box('base',d+2.32,x+.023*sign,high/2,.048,high,.029,0x62676b)
          if(this.luxury)b.box('steel',d+2.22,x+.068*sign,high/2,.074,high,.1,0x8a8172)
        }else{
          b.box('steel',d,x+sign*.15,high/2+.66,.17,high+1.4,.14,0x788282)
          if(isLabel){
            b.box('paint',d,x+.21*sign,2.7,.11,.81,3.64,0x1a2025)
            b.face(this.labels.name,d,x+.28*sign,2.7,3.53,.735,facing)
          }else if(openBays++%3===0){
            // Paired clip frames on the column, keeping views between bays.
            for(const dy of [-.5,.5])b.box('steel',d,x+.231*sign,2.58+dy,.062,.069,3.22,0x73797a)
            posters(d,2.58,.317)
          }
        }
      }
    }
  }
  private platformDoors(){
    const {t,st,gap,edge,side,batch:b,floor:f}=this
    const full=this.c.line.code==='N'&&st.i!==0
    const width=Math.max(1.96,t.doorWidth+.44)
    const top=f+(full?2.57:1.32)
    const trainHalf=this.c.halfTrain
    const positions:number[]=[]
    for(let i=0;i<t.count;i++){
      const centre=st.d+trainHalf-(i+.5)*t.length
      for(const dz of t.doors){
        const d=centre-dz
        positions.push(d)
        const sill=this.c.bodyEdge(centre,dz,side as 1|-1)
        if(edge-sill>.112){
          const pos=side*(sill+.745)
          this.steps.box('steel',d,pos,f-.014,t.doorWidth+.14,.035,.46,0xb7b6af,side*HALF)
          this.steps.box('paint',d,pos-side*.204,f+.007,t.doorWidth+.136,.012,.044,0xf8bb43,side*HALF)
          const other=this.opposite?.[2]
          if(other){
            other.box('steel',d,gap-pos,f-.014,t.doorWidth+.14,.035,.46,0xb7b6af,-side*HALF)
            other.box('paint',d,gap-pos+side*.204,f+.007,t.doorWidth+.136,.012,.044,0xf8bb43,-side*HALF)
          }
        }
      }
    }
    positions.sort((a,b)=>a-b)
    const strip=this.palette[1]
    const pattern=(edgeX:number,s:number,animated:boolean)=>{
      const x=edgeX+s*.17
      let cursor=this.a+.32
      const panel=(first:number,last:number)=>{
        const d=(first+last)/2,l=last-first-.04
        if(l<=0)return
        const wide=Math.max(.1,l-.057)
        b.box('paint',d,x,f+.47,.168,.94,wide,0xe2e4e1)
        b.box('rubber',d,x-s*.072,f+.09,.067,.18,wide,0x41454b)
        b.box('paint',d,x,f+.65,.188,.13,wide,strip)
        b.box('glass',d,x,(top+f+.94)/2,.066,top-f-.95,wide,0x8e9aa3)
        b.box('steel',d,x,top,.179,.086,wide+.05,0x9ea9b1)
        for(const o of [-1,1]){
          b.box('paint',d+o*wide*.485,x,(top+f)/2,.2,top-f,.093,0xc9cdcc)
          b.box('rubber',d+o*wide*.45,x-s*.098,f+.42,.011,.52,.02,0x576168)
          b.box('light',d+o*wide*.475,x-s*.017,top+.052,.12,.028,.095,0xe7a943)
        }
        b.box('steel',d,x-s*.107,f+.32,.027,.048,.26,0x727d82)
        if(l>2.3){
          b.box('base',d,x,f+.47,.192,.94,.033,0x767c82)
          b.box('steel',d,x,(top+f+.96)*.5,.091,top-f-.89,.034,0x828b99)
        }
      }
      for(let i=0;i<positions.length;i++){
        const d=positions[i]
        panel(cursor,d-width*.5)
        cursor=d+width*.5
        for(const o of [-1,1]){
          const leaf=animated?(o<0?this.slideA:this.slideB):this.opposite?.[o<0?0:1]??b
          const center=d+o*width*.25
          const xx=x+s*.086
          const span=width*.5-.017
          leaf.box('glass',center,xx,f+(top-f)*.57,.033,(top-f)*.78,span,0x8ebed6)
          leaf.box('paint',center,xx,f+.16,.055,.31,span,0x9ba3ab)
          leaf.box('paint',center,xx,f+.72,.055,.06,span,strip)
          leaf.box('steel',center,xx,top-.074,.067,.069,span,0x9da5a9)
          leaf.box('rubber',d+o*.015,xx,f+(top-f)*.49,.045,top-f-.06,.026,0x34383a)
          leaf.box('steel',d+o*(width*.5-.026),xx,f+(top-f)*.49,.057,top-f-.07,.058,0x798393)
          leaf.box('light',center,xx,f+.92,.04,.043,.122,0xd9ddcf)
          b.box('paint',d+o*(width*.5+.19),edgeX+s*1.28,f+.015,.61,.01,.066,strip)
        }
        if(i===positions.length-1&&animated)b.face(this.labels.car,d-width*.5-.62,x-s*.103,f+.71,.86,.267,-s*HALF)
      }
      panel(cursor,this.z-.36)
    }
    pattern(edge*side,side,true)
    if(!this.stacked)pattern(gap-edge*side,-side,false)
  }
  private furniture(){
    const {side:s,batch:b,st,floor:f,y,edge:e,gap}=this
    const [tiles,trim,dark]=this.palette
    const count=Math.floor((st.half-3)/6.2)
    const center=s>0?gap/2:(this.wall-e)/2
    const column=s>0?e+2.5:-(e+2.35)
    const theme=(this.seed%5+5)%5
    const ginza=st.stop.code==='G09',kyobashi=st.stop.code==='G10',tochomae=st.stop.code==='E28'
    const round=!ginza&&!kyobashi&&(this.luxury||this.c.line.code==='E'||theme===1)
    const height=y-f
    const start=st.d-count*6.2
    const stairs=st.d-9.5
    const stairX=s>0?center:this.wall+1.26
    const fittings=furnitureBays(count)
    for(let i=0;i<count*2+1;i++){
      const d=start+i*6.2
      const nearStair=d>stairs-1.5&&d<stairs+10.4
      const far=s<0?gap-column:gap-e-2.5
      for(const x of this.stacked?[column]:[column,far]){
        if(s>0&&Math.abs(x-column)<1&&x!==column)continue
        const radius=tochomae?.39:.274+(theme===3?.07:0)
        if(nearStair&&Math.abs(x-stairX)<(s>0?1.19:.94)+radius+.11)continue
        this.fixtures?.push({kind:'post',x,d:d-st.d,width:radius+.105,depth:radius+.066,round})
        const paint=st.stop.code==='E23'?0x2c2b30:this.luxury?0xc1bab1:this.historic?0x963d2b:tiles
        const delta=x===column?-s:s
        const pole=(h:number,thick:number,extra:number,mat:string,color:number)=>{
          if(round)b.pole(mat,d,x,h,radius+extra,thick,color)
          else b.box(mat,d,x,h,(radius+extra)*2,thick,(radius+extra)*2,color)
        }
        pole(f+height/2,height,0,this.luxury?'steel':'base',paint)
        if(ginza||kyobashi){
          // Layer an anodised reveal, a graded translucent inset and a thin
          // glossy cover. The glass catches the actual station reflections.
          const t=ginza?0xc4e37c:0xffcb79
          pole(f+.12,.24,.014,'steel',0x7d8080)
          pole(y-.11,.22,.012,'steel',0x595551)
          for(const side of [-1,1]){
            for(const off of [-1,1])b.box('steel',d+off*(radius-.025),x+side*radius,f+height*.5,.027,height-.19,.049,0x646360)
            const fx=x+side*(radius+.008)
            const amplitude=ginza?.21:.46
            b.sweep('light',d-radius+.042,d+radius-.042,[[fx,f+.234,1.37],[fx,f+.6,.52],[fx,f+height*.52,amplitude],[fx,y-.63,.45],[fx,y-.218,1.64]],t)
            b.box('glass',d,x+side*(radius+.012),f+height*.5,.006,height-.44,radius*2-.065,0x8e9878)
            b.box('steel',d+side*(radius+.019),x,f+height*.5,radius*2-.03,height-.22,.038,ginza?0x364141:0xbfa47e)
            const front=d+side*(radius+.041)
            b.face(ginza?'jade-post':'ochre-post',front,x,(y+f)*.5,radius*2-.084,height-.49,side>0?PI:0)
            b.face('glass',front+side*.005,x,(y+f)*.5,radius*2-.084,height-.49,side>0?PI:0,0x8c8880)
            for(const h of [f+.24,y-.22])b.box('lamp',d+side*(radius+.04),x,h,radius*2-.048,.035,.012,t)
          }
        }else if(tochomae){
          pole(f+.09,.18,.008,'steel',0x717473)
          for(let dy=1.02;dy<height-.12;dy+=1.04)pole(f+dy,.014,.004,'paint',0x545a5d)
          pole(y-.19,.38,.041,'steel',0x525656)
        }else{
          pole(f+.17,.34,.023,'steel',0x505962)
          pole(y-.22,.44,.045,'paint',dark)
          pole(y-.5,.096,.012,'paint',trim)
          pole(y-.6,.043,.012,'steel',0xbcc2c5)
          if(theme===0||this.luxury){
            pole(f+.76,.026,.01,'paint',trim)
            pole(f+.82,.016,.01,'paint',dark)
          }
        }
        b.face('shadow',d,x,f+.026,2,1.7,0,0xffffff,-HALF)
        const signX=x+delta*(radius+.025)
        b.box('steel',d,signX,f+1.6,.042,1.52,.408,0x8d979b)
        b.face(this.labels.pole,d,signX+delta*.024,f+1.6,.372,1.485,delta*HALF)
        b.box('steel',d,signX,f+.712,.039,.118,.404,0x84898c)
        b.face(this.labels.operator,d,signX+delta*.021,f+.712,.382,.104,delta*HALF)
        if(i%4===3){
          b.box('red',d,x-delta*(radius+.04),f+1.14,.12,.48,.23,tint(0x881816,.4))
        }
      }
      if(fittings[i]==='bench')this.bench(d+3.1,column+s*.22,s)
      if(fittings[i]==='machine')this.vending(d+2.06,s>0?center+.07:this.wall+.44,s)
      if(fittings[i]==='map'){
        const x=column+s*.24
        this.fixtures?.push({kind:'map',x,d:d-st.d+3.1,width:.085,depth:2.09})
        b.box('paint',d+3.1,x,f+1.49,.132,1.12,4.15,0x3b4248)
        b.face(this.labels.map,d+3.1,x-s*.075,f+1.49,4,1,-s*HALF)
        for(const o of [-1,1])b.box('steel',d+3.1+o*1.7,x,f+.52,.085,1.04,.085,0x636a70)
      }
    }
    this.stairs(stairs,stairX)
  }
  private stairs(d:number,x:number){
    const {batch:b,floor:f,y}=this
    const count=Math.ceil((y-f)/.157)
    const width=this.side>0?2.14:1.64
    this.fixtures?.push({kind:'stairs',x,d:d-this.st.d+count*.146,width:width/2+.12,depth:count*.153+.05})
    for(let j=0;j<count;j++){
      const h=(j+1)*.157
      b.box('base',d+j*.292,x,f+h/2,width,h,.294,0xaaa49c)
      b.box('steel',d+j*.292-.132,x,f+h,width,.014,.048,0xc0b9aa)
      if(j%6===0)b.box('paint',d+j*.292-.112,x,f+h+.007,width,.014,.036,0xd9ad48)
    }
    for(const o of [-1,1]){
      const xx=x+o*(width/2+.057)
      b.box('paint',d+count*.146,xx,(f+y)/2,.106,y-f,count*.305,0x8c8e8d)
      b.rod('steel',b.coord(d,xx-o*.11,f+.82),b.coord(d+count*.292,xx-o*.11,y+.82),.038,0xddd5c8)
      b.rod('strip',b.coord(d,xx-o*.059,f+.39),b.coord(d+count*.292,xx-o*.059,y+.39),.018,0xffe7ad)
    }
    b.box('rubber',d-.48,x,y-.7,width+.29,.56,.14,0x22252a)
    b.face(this.labels.exit,d-.556,x,y-.7,width+.19,.51,0)
  }
  private bench(d:number,x:number,s:number){
    const {batch:b,floor:f}=this
    this.fixtures?.push({kind:'bench',x,d:d-this.st.d,width:.274,depth:1.255})
    for(let j=0;j<5;j++){
      const dz=d+(j-2)*.485
      b.box('paint',dz,x,f+.432,.446,.095,.45,this.historic?0x975138:0x737f88)
      b.box('paint',dz,x+s*.232,f+.645,.077,.478,.45,this.luxury?0x997d60:this.palette[2],0,0,-s*.11)
      b.box('steel',dz,x+s*.23,f+.812,.085,.028,.432,0x979690)
    }
    for(const o of [-1,1]){
      b.box('steel',d+o*.86,x,f+.236,.081,.43,.088,0x565d60)
      b.box('steel',d+o*1.22,x,f+.62,.43,.06,.042,0x6d7477)
    }
    b.box('steel',d,x,f+.362,.128,.07,2.35,0x525b5f)
    b.face('shadow',d,x,f+.03,1.58,4.4,0,0xffffff,-HALF)
  }
  private vending(d:number,x:number,s:number){
    const {batch:b,floor:f}=this
    this.fixtures?.push({kind:'machine',x,d:d-this.st.d,width:.414,depth:.6})
    const front=x-s*.384
    b.box('paint',d,x,f+.939,.73,1.86,1.15,0xf1efe9)
    b.box('rubber',d,x,f+.091,.736,.16,1.17,0x292f34)
    b.box('light',d,front,f+1.376,.038,.82,1.053,0xa9bdc9)
    b.box('strip',d,front,f+1.829,.059,.074,1.054,0x7a9aea)
    const rng=random(143)
    for(let j=0;j<3;j++){
      b.box('paint',d,front-s*.024,f+1+j*.235,.045,.06,1.05,0x3469ac)
      for(let i=0;i<10;i++){
        const dd=d+(i-4.5)*.098
        const col=[0x489c4d,0xbd3b20,0x426294,0xfbc467,0x865137,0xcfdaee][Math.floor(rng()*6)]
        b.pole('light',dd,front-s*.028,f+1.114+j*.235,.031,.151,col)
        b.box('light',dd,front-s*.053,f+1+j*.235,.02,.032,.055,0xedf7ee)
      }
    }
    b.box('glass',d,front-s*.065,f+1.39,.024,.78,1.064,0x869eb8)
    b.box('rubber',d,front,f+.33,.04,.234,.87,0x20242a)
    b.box('base',d+.29,front,f+.795,.065,.239,.28,0x485465)
    b.box('light',d+.29,front-s*.045,f+.811,.012,.065,.171,0x90d486)
  }
  private get stripHeight(){
    const code=this.st.stop.code
    return this.shibuya?5.46:this.y-(code==='G09'||code==='G10'?.356:.26)
  }
  private canopy(){
    const {batch:b,side:s,st,a,z,gap,wall,farWall,y,edge:e}=this
    const ceiling=this.palette[3]
    const widths=farWall-wall
    const open=this.elevated&&!this.shibuya
    const ginza=st.stop.code==='G09',kyobashi=st.stop.code==='G10',tochomae=st.stop.code==='E28'
    if(!this.shibuya){
      const roofMin=open?Math.max(wall,-4.6):wall-.24,roofMax=open?Math.min(farWall,gap+4.6):farWall+.24
      b.sweep('cement',a,z,[[roofMin,y+.24,.48],[(roofMin+roofMax)/2,y+.24,1],[roofMax,y+.24,.48]],ceiling,2.3)
      const div=ginza?1.44:kyobashi?1.16:this.luxury?.207:this.metal?.38:.56
      for(let x=roofMin;x<roofMax;x+=div){
        b.sweep('base',a,z,[[x,y+.1,.6],[x,y+.043],[x+div*(ginza||kyobashi?.992:.88),y+.043],[x+div,y+.107,.5]],ginza?0x202026:this.luxury?0xa69f8e:ceiling,1,4.2)
      }
      for(let d=a;d<z;d+=2.8){
        b.box('steel',d,gap/2,y-.037,roofMax-roofMin,.137,.082,ginza?0x343336:this.metal?0x77838a:0x858478)
        if(ginza||kyobashi){
          for(const x of [e+.96,gap-e-.96]){
            b.box('paint',d,x,y-.205,2.12,.203,2.789,ginza?0xf2efe7:0xf2e4d3)
            b.pole('rubber',d,x,y-.308,.182,.024,0x3d3d3e)
            b.pole('lamp',d,x,y-.328,.132,.029,tint(0xffefd2,1.36))
            if(kyobashi){
              b.box('rubber',d+.92,x,y-.311,1.32,.05,.297,0x262521)
              for(let j=0;j<6;j++)b.box('steel',d+.81+.044*j,x,y-.339,1.32,.03,.013,0x938c7f)
            }
          }
        }
        if(open)b.box('steel',d,gap/2,y-.116,widths,.19,.18,0x665e54)
      }
    }else{
      const arch:ProfilePoint[]=[]
      for(let i=0;i<=32;i++){
        const t=i/32
        const x=wall+t*widths
        const h=4.67+Math.pow(Math.sin(PI*t),.54)*3.04+.79*Math.abs(Math.sin(t*2*PI))
        arch.push([x,h])
      }
      b.sweep('porcelain',a,z,arch,0xfdffff,3.6,3)
      for(let d=a;d<z;d+=2.8)for(let i=1;i<arch.length;i++){
        const [x0,y0]=arch[i-1],[x1,y1]=arch[i]
        b.rod('paint',b.coord(d,x0,y0-.14),b.coord(d,x1,y1-.14),.11,0xf4f6f6,.31)
      }
    }
    const lightY=this.stripHeight
    const xs=this.stacked?[s*(e+.72),s*(e+2.87)]:[s*(e+.72),s*(e+2.87),gap-s*(e+.72),gap-s*(e+2.87)]
    if(s>0)xs.push(gap/2)
    if(ginza||kyobashi)xs.splice(0,xs.length,e+.115,gap-e-.115,...(kyobashi?[gap/2]:[]))
    for(const x of xs){
      b.sweep('steel',a,z,[[x-.145,lightY-.035],[x-.145,lightY+.091],[x+.145,lightY+.091],[x+.145,lightY-.035]],0x7b8081)
      for(let d=st.d-Math.floor((st.half-1.4)/2.8)*2.8;d<z-1.16;d+=2.8){
        b.box('lamp',d,x,lightY,.182,.072,ginza||tochomae?2.792:this.luxury?2.738:2.46,
          tint(ginza?0xf2faff:tochomae?0xd9edff:kyobashi||this.luxury?0xffeed1:0xe9f3ff,1.58))
        b.box('base',d+1.25,x,lightY-.013,.207,.085,.017,0x52565a)
      }
    }
    if(!ginza&&!kyobashi)for(const x of this.stacked?[-s*1.2]:[-s*1.2,gap+s*1.2]){
      for(let i=0;i<4;i++){
        const xx=x+i*.13
        b.sweep('steel',a,z,[[xx-.04,y-.24],[xx,y-.292],[xx+.046,y-.244],[xx+.04,y-.167],[xx-.04,y-.167]],i===0?0x91665c:0x77706a,1,3.3)
      }
      for(let d=a+2;d<z;d+=4.2){
        b.box('steel',d,x+.15,y-.318,.69,.065,.08,0x414447)
        b.box('strip',d,x-.28,y-.182,.089,.08,2.2,0xd9e9fb)
      }
    }
    // Suspended station boards and real connection colours.
    let j=0
    // Signs and their paired indicators hang between the 6.2 m pillar
    // centres. A cumulative phase error previously intersected end pillars.
    for(let d=st.d+1.97-Math.floor((st.half+.6)/12.4)*12.4;d<z-3.1;d+=12.4,j++){
      const x=s*(e+1.49)
      const h=Math.min(3.96,this.floor+2.57)
      const key=j%3===2?this.labels.exit:this.labels.platform
      const width=j%3===2?2.08:2.54
      b.box('rubber',d,x,h,width,.578,.14,0x343a3f)
      b.face(key,d-.074,x,h,width-.097,.494,0)
      b.face(key,d+.074,x,h,width-.097,.494,PI)
      for(const off of [-.76,.76]){
        b.box('steel',d,x+off,(y+h)/2,.035,y-h,.035,0x7f888b)
      }
      if(j%3===0){
        b.box('rubber',d+2.15,x,h,2.45,.657,.17,0x131719)
        b.face(this.labels.led,d+2.058,x,h,2.37,.593,0)
        b.face(this.labels.led,d+2.242,x,h,2.37,.593,PI)
        for(const off of [-.72,.72])b.box('steel',d+2.15,x+off,(y+h)/2,.038,y-h,.038,0x8c9194)
      }
      // The other edge of the island has its own destination and warning
      // display. Reuse the longitudinal bays between the same pairs of pillars.
      const {oppositePlatform,oppositeLed}=this.labels
      if(oppositePlatform&&oppositeLed){
        const otherX=gap-e-1.49
        const board=(at:number,key:string,width:number,height:number)=>{
          b.box('rubber',at,otherX,h,width,height,.16,0x222932)
          b.face(key,at-.09,otherX,h,width-.09,height-.078,0)
          b.face(key,at+.09,otherX,h,width-.09,height-.078,PI)
          for(const off of [-.72,.72])b.box('steel',at,otherX+off,(y+h)/2,.038,y-h,.038,0x737980)
        }
        board(d,oppositePlatform,2.54,.578)
        if(j%3===0)board(d+2.15,oppositeLed,2.45,.657)
      }
      if(this.historic){
        b.pole('lamp',d+1.8,x+s*.69,3.91,.169,.52,0xff5621)
        for(const t of [-1,1])b.pole('base',d+1.8,x+s*.69,3.91+t*.28,.14,.067,0x302623)
      }
      if(this.luxury&&!ginza){
        for(let k=0;k<20;k++){
          const theta=k*PI/10,end=theta+PI/10
          const radius=.81,dd=d+4.4,xx=s*(e+1.79)
          b.rod('strip',b.coord(dd+radius*Math.cos(theta),xx+radius*Math.sin(theta),lightY-.3),
            b.coord(dd+radius*Math.cos(end),xx+radius*Math.sin(end),lightY-.3),.044,0xffe5bb)
        }
      }
    }
  }
  private ends(){
    const {batch:b,a,z,st,c,side,edge,gap,wall,y,floor}=this
    const x=side*(edge+.29)
    for(const d of [a,z]){
      gateOfTunnel(b,d)
      const dir=d===z?-1:1
      const endWidth=side>0?gap-edge*2:-wall-edge
      const center=side>0?gap/2:(wall-edge)/2
      if(!this.elevated){
        b.box('cement',d,center,(y+floor)/2,endWidth,y-floor+.25,.28,0xa4a8a7)
        b.box('rubber',d+dir*.142,center,floor+1.04,1.22,2.15,.047,0x393e3d)
        b.box('paint',d+dir*.193,center,floor+1.04,1.093,2.06,.069,0x787e7e)
        b.box('glass',d+dir*.24,center,floor+1.51,.81,.54,.024,0x474a47)
        b.box('light',d+dir*.24,center,floor+2.34,.5,.23,.041,0x45bd8b)
        if(side<0&&!this.stacked)b.box('cement',d,gap-center,(y+floor)/2,endWidth,y-floor,.22,0x878580)
      }else{
        b.box('steel',d,center,floor+.65,endWidth,1.22,.1,0x76777b)
      }
      for(const x of [side*(edge+.36),gap-side*(edge+.36)]){
        b.pole('base',d+dir*.5,x,floor+1.32,.054,2.62,0x777875)
        for(let j=0;j<5;j++)b.pole('paint',d+dir*.5,x,floor+.5+j*.34,.061,.16,0xffb535)
      }
    }
    const at=st.d+c.halfTrain+2.7
    b.box('steel',at,x,1.91,.044,1.75,.045,0x625f56)
    b.box('base',at,x,2.602,.44,.443,.08,0x262729)
    b.face(this.labels.stop,at-.044,x,2.602,.407,.407,0)
    for(const o of [-1,1]){
      const d=at-2.7+o*.15
      b.box('light',d,0,.01,.96,.008,.087,0xffbd36)
    }
  }
  update(open:number,other=0){
    if(this.opposite&&other!==this.lastOpposite){
      const span=other*Math.max(.93,this.t.doorWidth*.5+.17)
      this.opposite[0].slide(-span);this.opposite[1].slide(span)
      this.opposite[2].slide(Math.min(other*4,1)*.49)
      this.lastOpposite=other
    }
    if(open===this.last)return
    const distance=open*Math.max(.93,this.t.doorWidth*.5+.17)
    this.slideA.slide(-distance);this.slideB.slide(distance)
    this.steps.slide(Math.min(open*4,1)*.49)
    this.last=open
  }
  dispose(reuseSigns=false){
    this.jobs.length=0
    this.group.removeFromParent()
    // A walkable replacement at the exact same station takes ownership
    // of the existing name, map, direction and column textures.
    if(!reuseSigns)this.labels.dispose()
    this.batch.dispose();this.slideA.dispose();this.slideB.dispose();this.steps.dispose()
    this.opposite?.forEach(b=>b.dispose())
  }
}
