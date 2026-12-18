import type {Course,Platform} from '../course.ts'
import {type Network,isToei,type Line,type Stop,mainCode} from '../lines.ts'
import {canvasMap,font,latin,type Surfaces} from './materials.ts'
import {displayLine,displayText,drawMark,drawOperator} from '../identity.ts'
import {isEnglish,serviceEnglish} from '../i18n.ts'
type Ctx=CanvasRenderingContext2D
const text=(c:Ctx,t:string,x:number,y:number,size:number,col:string,w:number,align:CanvasTextAlign='center',weight=700,en=false)=>{
  c.fillStyle=col;c.font=weight+' '+size+'px '+(en?latin:font)
  c.textAlign=align;c.textBaseline='middle';c.fillText(t,x,y,w)
}
function disc(c:Ctx,line:Line,x:number,y:number,r:number,txt:string){
  drawMark(c,txt,x,y,r*.96,line.color)
}
const arrow=(c:Ctx,x:number,y:number,dir:number,size:number,col:string)=>{
  c.save();c.translate(x,y);c.rotate(dir);c.fillStyle=col
  const p= new Path2D('M-1 -.16H.39L0 -.56L.29 -.83L1.04 0L.29 .83L0 .56L.39 .16H-1Z')
  c.scale(size,size);c.fill(p);c.restore()
}
export type BoardService={type:string;destination:Stop;pass:boolean}
export function signs(kit:Surfaces,c:Course,st:Platform,net:Network,queue?:(()=>string)[],run?:BoardService,walkable=false,otherNumber?:string){
  const keys:string[]=[]
  const code=st.stop.code,line=c.line
  const route=displayLine(line.code)
  const toei=isToei(line.code)
  const dark=toei?'#122e3e':'#111e35',ivory='#f4f6f0'
  const next=c.stations[st.index+1]?.stop
  const prev=c.stations[st.index-1]?.stop
  const last=c.stations.at(-1)!.stop
  const links=Object.values(net).filter(l=>l.stops.some(s=>s.name===st.stop.name)&&l.code!==line.code&&l.code!=='Mb')
  const make=(id:string,w:number,h:number,draw:(ctx:Ctx,w:number,h:number)=>void,brightness=.97)=>{
    // These signs share a line and a lifetime with the material kit. Keep
    // station-specific canvases local so a discarded platform releases them.
    const shared=['stop','operator','car'].includes(id)||id==='led'&&!walkable
    const variant=id==='led'?[run?.type,run?.destination.code,run?.pass,run?.destination===st.stop].join('_'):''
    const key=shared?'common_'+line.code+'_'+id+variant:code+'_'+st.index+'_'+id
    if(!shared)keys.push(key)
    if(kit.has(key))return key
    // Static signs are painted once and read back for a WebGL texture.
    // Keep the 2D canvas out of the live scene's GPU command queue.
    const paint=()=>kit.has(key)?key:kit.sign(key,canvasMap(w,h,draw,true),brightness)
    if(queue)queue.push(paint)
    else paint()
    return key
  }
  const lowerNumbers=['T','F','Y','N','Z','Mb'].includes(line.code)
  const number=st.platform??((c.dir===1)===lowerNumbers?'1':'2')
  const name=make('name',1536,320,(p,w,h)=>{
    const s=st.stop,side=-st.side
    p.fillStyle=ivory;p.fillRect(0,0,w,h)
    p.fillStyle=dark;p.fillRect(0,203,w,118)
    p.fillStyle=line.color;p.fillRect(0,184,w,19)
    disc(p,line,118,94,76,s.code)
    drawOperator(p,line.code,283,72,40)
    text(p,route.operator,283,138,22,dark,161,'center',650)
    text(p,s.name,w/2,75,91,dark,738)
    text(p,s.en,w/2,148,43,dark,738,'center',570,true)
    if(links.length){
      links.slice(0,4).reverse().forEach((l,i)=>disc(p,l,w-55-i*74,96,34,mainCode(l.code)))
    }
    function sideLabel(stop:Stop|undefined,dir:number,major:boolean){
      if(!stop)return
      const x=dir>0?w-147:147,align=dir>0?'right':'left'
      text(p,stop.name,x,240,45,'#fff',485,align,600)
      text(p,stop.en,x,288,27,'#e5ecf4',484,align,540,true)
      disc(p,line,dir>0?w-72:72,260,45,stop.code)
      if(major)arrow(p,w/2+dir*125,261,dir>0?0:Math.PI,44,line.color)
    }
    sideLabel(next,side,true);sideLabel(prev,-side,false)
  })
  const pole=make('column',256,1024,(p,w,h)=>{
    p.fillStyle=dark;p.fillRect(0,0,w,h)
    p.fillStyle=line.color;p.fillRect(0,0,w,34)
    disc(p,line,w/2,151,89,code)
    const size=Math.min(102,595/st.stop.name.length)
    ;[...st.stop.name].forEach((char,i)=>text(p,char,w/2,548+(i-(st.stop.name.length-1)/2)*size,size*.94,'#fff',183))
    text(p,st.stop.en,w/2,920,27,'#fff',232,'center',510,true)
    p.fillStyle=line.color;p.fillRect(0,989,w,35)
  },.71)
  const direction=(id:string,number:string,next:Stop|undefined,last:Stop)=>make(id,1280,256,(p,w,h)=>{
    p.fillStyle=dark;p.fillRect(0,0,w,h)
    p.fillStyle=line.color;p.fillRect(0,211,w,45);p.fillRect(0,0,174,h)
    text(p,number,87,120,184,'#121c26',150,'center',780,true)
    disc(p,line,279,107,75,line.code)
    text(p,(next?.name??last.name)+(next&&next.name!==last.name?'・'+last.name:'')+' 方面',386,69,62,'#fff',842,'left')
    text(p,'For '+(next?.en&&next.name!==last.name?next.en+' & ':'')+last.en,389,156,36,'#d7e4f6',842,'left',490,true)
    text(p,route.name,202,232,29,dark,427,'left',750)
    text(p,route.en,w-25,233,27,dark,544,'right',690,true)
  },1.23)
  const platform=direction('platform',number,next,last)
  const oppositePlatform=walkable&&st.side===1&&st.layout!=='stacked'&&prev?
    direction('opposite-platform',otherNumber??(number==='1'?'2':'1'),prev,c.stations[0].stop):undefined
  const exit=make('exit',1024,256,(p,w,h)=>{
    p.fillStyle='#ffda27';p.fillRect(0,0,w,h)
    arrow(p,101,123,-Math.PI/2,71,'#101219')
    text(p,'出口',199,86,100,'#101219',310,'left')
    text(p,'Exit',207,192,51,'#101219',270,'left',620,true)
    p.fillStyle='#101219';p.fillRect(475,35,5,186)
    if(links.length){
      text(p,'のりかえ',539,73,50,dark,395,'left')
      links.slice(0,4).forEach((l,i)=>disc(p,l,590+i*111,167,48,l.code))
    }else{
      text(p,'改札口',545,82,74,dark,380,'left')
      text(p,'Ticket Gates',549,181,43,dark,391,'left',520,true)
    }
  },1.18)
  const map=make('map',2048,512,(p,w,h)=>{
    p.fillStyle='#eef1ed';p.fillRect(0,0,w,h)
    p.fillStyle=dark;p.fillRect(0,0,w,88)
    disc(p,line,63,44,36,line.code)
    text(p,route.name,116,42,43,'#fff',430,'left')
    drawOperator(p,line.code,w/2-146,44,34)
    text(p,route.operator,w/2+34,42,35,'#f4f7f5',284,'center',700)
    text(p,route.en,w-39,46,33,'#fff',552,'right',600,true)
    const order=st.side===1?[...c.stations].reverse():c.stations
    const delta=(w-125)/(order.length-1)
    p.fillStyle=line.color;p.fillRect(62,320,w-125,24)
    order.forEach((item,i)=>{
      const x=i*delta+62
      const hot=item.index===st.index
      if(hot){
        p.fillStyle='#e54929';p.beginPath();p.moveTo(x,292);p.lineTo(x-21,268);p.lineTo(x+21,268);p.fill()
      }
      const size=Math.min(31,143/item.stop.name.length)
      ;[...item.stop.name].forEach((a,k)=>text(p,a,x,138+k*size,size,hot?'#b72718':'#101923',delta-4))
      disc(p,line,x,331,Math.min(34,delta*.4),item.stop.code)
      const options=Object.values(net).filter(l=>l.stops.some(s=>s.name===item.stop.name)&&l.code!==line.code&&l.code!=='Mb')
      options.slice(0,3).forEach((l,k)=>disc(p,l,x,392+k*43,20,l.code))
    })
  },.79)
  const drawBoard=(p:Ctx,w:number,h:number,board=run)=>{
    p.fillStyle='#060b0b';p.fillRect(0,0,w,h)
    const dest=board?.destination??last,type=displayText(board?.type||'各駅停車')
    if(board?.pass){
      text(p,'電車が通過します',512,65,77,'#ff982d',900)
      text(p,'TRAIN PASSING',512,177,60,'#ffd388',910,'center',720,true)
    }else{
      const end=dest===st.stop
      text(p,end?'終着':'先発',22,62,56,'#de8131',143,'left')
      text(p,type,205,62,57,'#50e298',271,'left')
      text(p,dest.name,750,62,61,'#f99730',503)
      text(p,end?'Terminus':serviceEnglish(type),25,168,47,'#73d898',449,'left',570,true)
      text(p,dest.en,753,167,49,'#de8131',497,'center',580,true)
    }
    for(let i=0;i<h;i+=5){p.fillStyle='#0008';p.fillRect(0,i,w,1.4)}
    for(let i=0;i<w;i+=5){p.fillStyle='#0006';p.fillRect(i,0,1,h)}
  }
  const led=make('led',1024,256,drawBoard,1.8)
  const oppositeLed=oppositePlatform?make('opposite-led',1024,256,(p,w,h)=>
    drawBoard(p,w,h,{type:'各駅停車',destination:c.stations[0].stop,pass:false}),1.8):undefined
  const setService=(service:BoardService,opposite=false)=>{
    const key=opposite?oppositeLed:led
    if(!walkable||!key||!kit.has(key))return
    const texture=kit.material(key).map!
    const canvas=texture.image as HTMLCanvasElement
    drawBoard(canvas.getContext('2d')!,canvas.width,canvas.height,service)
    texture.needsUpdate=true
  }
  const stopBoard=(p:Ctx,w:number,h:number)=>{
    p.fillStyle='#f4f4e9';p.fillRect(0,0,w,h)
    p.fillStyle='#18202c';p.fillRect(5,5,246,246)
    if(isEnglish()){
      text(p,'停',128,74,119,'#f2f1e9',213)
      text(p,'STOP',128,169,70,'#f2f1e9',215,'center',800,true)
    }else text(p,'停',128,112,166,'#f2f1e9',213)
    p.fillStyle=line.color;p.fillRect(0,214,256,42)
  }
  const stop=make('stop',256,256,stopBoard,.74)
  const refreshLanguage=()=>{
    // Queued signs pick up the current language when first painted.
    if(!kit.has(stop))return
    const texture=kit.material(stop).map!
    const canvas=texture.image as HTMLCanvasElement
    stopBoard(canvas.getContext('2d')!,canvas.width,canvas.height)
    texture.needsUpdate=true
  }
  const car=make('car',512,160,(p,w,h)=>{
    p.fillStyle=dark;p.fillRect(0,0,w,h)
    p.fillStyle=line.color;p.fillRect(0,0,100,h)
    text(p,'1',48,78,108,'#161a22',84)
    text(p,'号車　優先席',121,57,41,'#fff',358,'left')
    text(p,'Car 1   Priority Seats',125,113,27,'#d2dfed',344,'left',540,true)
  },.72)
  const operator=make('operator',640,174,(p,w,h)=>{
    p.fillStyle='#f5f5f0';p.fillRect(0,0,w,h)
    drawOperator(p,line.code,87,h/2,72)
    text(p,route.operator,393,63,63,dark,403,'center',760)
    text(p,route.operatorEn,393,128,32,dark,404,'center',580,true)
    for(const px of [10,w-10])for(const py of [10,h-10]){
      p.fillStyle='#788088';p.beginPath();p.arc(px,py,4,0,Math.PI*2);p.fill()
    }
  },.73)
  return {name,pole,platform,exit,map,led,oppositePlatform,oppositeLed,stop,car,operator,setService,refreshLanguage,dispose:()=>kit.remove(keys)}
}
