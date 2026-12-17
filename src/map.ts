import {City,type Viewport} from './city.ts'
import {displayCode,drawMark} from './identity.ts'
import {tr,place,lineName,stationName,serviceType} from './i18n.ts'
import {branches,clamp,destIndex,mainCode,mix,pointAt,position,smoothstep,type Journey,type Line,type Network,type Stop,type Vehicle,type Dir} from './lines.ts'
import {serviceStops} from './services.ts'

export type Pick={line:Line;index:number;train?:Vehicle}
type Hit=Pick&{x:number;y:number;r:number}
type Box=[x:number,y:number,w:number,h:number]
type Candidate={line:Line;stop:Stop;index:number;priority:number}
const hubs=new Set('東京 新宿 渋谷 池袋 銀座 上野 浅草 北千住 大手町 日本橋 新橋 六本木 飯田橋 九段下 表参道 押上 目黒 中野 和光市 荻窪 西船橋 門前仲町 代々木上原 西高島平 光が丘 本八幡 西馬込 新木場 中目黒 赤羽岩淵'.split(' '))
const landmarks:[string,string,number,number][]=[
  ['皇居','Imperial Palace',70,-627],['新宿御苑','Shinjuku Gyoen',-3560,-566],
  ['代々木公園','Yoyogi Park',-4700,895],['上野公園','Ueno Park',2080,-4060],
  ['東京湾','Tokyo Bay',5400,7290],['明治神宮','Meiji Shrine',-4360,380],
  ['浜離宮','Hama-rikyu Gardens',1300,2240],['隅田川','Sumida River',4520,-1670],
]
const collision=(a:Box,b:Box,space=0)=>a[0]<b[0]+b[2]+space&&a[0]+a[2]+space>b[0]&&a[1]<b[1]+b[3]+space&&a[1]+a[3]+space>b[1]
const inBox=(b:Box,x:number,y:number)=>x>b[0]&&x<b[0]+b[2]&&y>b[1]&&y<b[1]+b[3]
const norm=(n:number)=>Math.round(n*10)/10
const zoomMin=.013,zoomMax=1.28
const labelFont='"Inter Variable","Noto Sans JP Variable","Yu Gothic UI",sans-serif'
function stationGlyph(c:CanvasRenderingContext2D,x:number,y:number,r:number){
  c.beginPath()
  c.roundRect(x-r,y-r,2*r,2*r,r*.5)
}

export class RailMap {
  base:HTMLCanvasElement
  overlay:HTMLCanvasElement
  private city:City
  private v:Viewport={x:0,y:0,z:.08,w:0,h:0,cx:0,cy:0,ratio:1}
  private center={x:0,y:0}
  private selected:Journey
  private network:Network
  private feed:Vehicle[]=[]
  private feedTime=0
  private lines=new Map<Line,Path2D>()
  private candidates:Candidate[]=[]
  private hits:Hit[]=[]
  private trainHits:Hit[]=[]
  private texts:(Box&{hit?:Pick})[]=[]
  private pointers=new Map<number,{x:number;y:number}>()
  private lastTap?:{x:number;y:number;t:number}
  private compactLandscape=false
  private pinWidth=0
  private pinch=0
  private click?:{x:number;y:number}
  private unclean=true
  private moving=false
  private paused=false
  private first=true
  private fitted?:{line?:Line;trip:boolean}
  private animation?:{from:Viewport;to:{x:number;y:number;z:number};time:number}
  private mark={x:0,y:0}
  private clock=0
  player?:{line:Line;d:number;dir:Dir}
  private countNames=new Map<string,number>()
  private lastHover=''
  trains:'all'|'live'|'off'='all'
  solo=false
  labels=true
  label:HTMLElement
  tooltip:HTMLElement
  onPick:(hit:Pick)=>void=()=>{}
  onStation:(hit:Pick)=>void=()=>{}
  onBlank:()=>void=()=>{}
  get cityVisible(){return this.city.visible}
  set cityVisible(yes:boolean){this.city.visible=yes}
  constructor(host:HTMLElement,network:Network,initial:Journey){
    this.network=network;this.selected=initial
    this.base=host.querySelector('#base-map')!
    this.overlay=host.querySelector('#markers')!
    this.tooltip=host.querySelector('#hover-map')!
    this.label=host.querySelector('#selected-marker')!
    this.city=new City(()=>this.invalidate())
    for(const code of branches){
      const line=network[code],p=new Path2D()
      for(const [x,y] of line.path)p.lineTo(x,y)
      this.lines.set(line,p)
      for(const st of line.stops)this.countNames.set(st.name,(this.countNames.get(st.name)||0)+1)
    }
    for(const line of this.lines.keys())line.stops.forEach((stop,index)=>{
      const count=this.countNames.get(stop.name)!
      const priority=(hubs.has(stop.name)?12:0)+count+(index===0||index===line.stops.length-1?4:0)
      this.candidates.push({line,stop,index,priority})
    })
    new ResizeObserver(()=>this.resize()).observe(host)
    new ResizeObserver(([entry])=>{
      this.pinWidth=entry.contentRect.width
      this.invalidate()
    }).observe(this.label.firstElementChild!)
    this.resize()
    this.input()
    document.fonts.ready.then(()=>this.invalidate())
    this.tick(0)
  }
  private resize(){
    if(this.paused)return
    const w=this.base.clientWidth,h=this.base.clientHeight
    if(!w||!h)return
    const v=this.v
    const oldCenter=this.center,wx=v.x+(this.center.x-v.cx)/v.z,wy=v.y+(this.center.y-v.cy)/v.z
    v.ratio=Math.min(2,window.devicePixelRatio||1)
    for(const canvas of [this.base,this.overlay]){
      const width=Math.round(v.ratio*w),height=Math.round(v.ratio*h)
      if(canvas.width!==width)canvas.width=width
      if(canvas.height!==height)canvas.height=height
    }
    v.w=w;v.h=h;v.cx=w/2;v.cy=h/2
    this.compactLandscape=matchMedia('(max-height:524px) and (min-width:460px)').matches
    const mobile=w<740&&!this.compactLandscape
    const inset=mobile?0:this.compactLandscape?clamp(w*.4,264,315):Math.min(423,Math.max(334,w*.28))+16
    this.center={x:w/2+inset*.48,y:mobile?Math.max(122,(h-250)*.5):h*.477}
    if(this.first){this.first=false;this.home(false)}
    else if(this.fitted)this.fit(this.fitted.line,this.fitted.trip,false)
    else if(this.center.x!==oldCenter.x||this.center.y!==oldCenter.y){
      this.animation=undefined
      this.goto(wx,wy,v.z,false)
    }else this.invalidate()
  }
  setVisible(yes:boolean){
    this.paused=!yes
    if(yes){
      this.resize()
      if(this.player){
        const p=pointAt(this.player.line.path,this.player.d)
        this.goto(p.x,p.y,Math.max(.178,this.v.z),false)
      }
      // A WebKit compositor pass can happen before the next animation
      // callback. Rebuild both released canvases in the same turn as reveal.
      this.invalidate()
      this.drawFrame(performance.now())
    }else{
      this.pointers.clear();this.moving=false;this.click=undefined
      this.hideTip()
      for(const canvas of [this.base,this.overlay])canvas.width=canvas.height=0
      this.city.releaseCanvas()
    }
  }
  setFeed(trains:Vehicle[],time:number){
    this.feed=trains.slice();this.feedTime=time
    this.sortTrains()
    // Paint the independent marker layer with the service counters. The
    // static city layer may take several frames to finish on mobile GPUs.
    if(!this.paused&&this.v.w&&!document.hidden){
      this.clock=performance.now()
      this.animate(this.clock)
    }
  }
  private sortTrains(){
    const code=this.selected.line.code
    this.feed.sort((a,b)=>Number(b.line===code)-Number(a.line===code)||Number(b.basis==='live')-Number(a.basis==='live'))
  }
  private planned(line:Line,index:number){
    const plan=this.selected,calls=serviceStops(plan)
    if(line!==plan.line||!calls?.length||(index-plan.start)*plan.dir<0||(index-destIndex(plan))*plan.dir>0)return
    return calls.includes(index)?'stop':'pass'
  }
  setJourney(plan:Journey,fly:'none'|'center'|'fit'|'reveal'='none'){
    const changed=plan.line!==this.selected.line
    if(changed||this.fitted?.trip)this.fitted=undefined
    this.selected=plan
    if(changed)this.sortTrains()
    this.hideTip()
    const s=plan.line.stops[plan.start]
    if(fly==='fit')this.fit(plan.line,!!plan.service)
    if(fly==='center')this.goto(s.x,s.y,Math.max(.125,this.v.z))
    if(fly==='reveal'){
      const px=this.xy(s)
      if(px.x<(this.v.w<740?50:438)||px.x>this.v.w-82||px.y<120||px.y>this.v.h-(this.v.w<740?295:120))
        this.goto(s.x,s.y,Math.max(.072,this.v.z))
    }
    this.invalidate()
  }
  refreshLanguage(){this.hideTip();this.invalidate()}
  invalidate(){this.unclean=true}
  home(animate=true){
    const {w,h}=this.v
    const z=w<740?clamp(w/8350,.043,.072):clamp(Math.min((w-322)/12950,h/9440),.059,.141)
    this.goto(-170,140,z,animate)
  }
  private goto(x:number,y:number,z:number,animate=true,min=zoomMin){
    const v=this.v
    this.fitted=undefined;this.animation=undefined
    z=clamp(z,min,zoomMax)
    const to={x:x+(v.cx-this.center.x)/z,y:y+(v.cy-this.center.y)/z,z}
    if(animate&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      this.animation={from:{...v},to,time:performance.now()}
    else Object.assign(v,to)
    this.invalidate()
  }
  locate(){
    const plan=this.selected
    const p=plan.train?pointAt(plan.line.path,position(plan.train,plan.line)):plan.line.stops[plan.start]
    this.goto(p.x,p.y,Math.max(this.v.z,.126))
  }
  fit(line?:Line,trip=false,animate=true){
    let p=(line?[line]:[...this.lines.keys()]).flatMap(l=>l.path)
    if(line&&trip){
      const a=line.stops[this.selected.start],b=line.stops[destIndex(this.selected)]
      p=p.filter(v=>v[2]>=Math.min(a.d,b.d)&&v[2]<=Math.max(a.d,b.d))
      p.push([a.x,a.y,a.d],[b.x,b.y,b.d])
    }
    const xs=p.map(a=>a[0]),ys=p.map(a=>a[1])
    const a=Math.min(...xs),b=Math.max(...xs),c=Math.min(...ys),d=Math.max(...ys)
    const w=this.v.w,h=this.v.h,m=w<740&&!this.compactLandscape
    const space=this.compactLandscape?clamp(w*.4,264,315)+92:Math.min(540,w*.38+95)
    const zoom=Math.min((w-(m?86:space))/Math.max(1,b-a),Math.max(40,h-(m?478:211))/Math.max(1,d-c))
    this.goto((a+b)/2,(c+d)/2,zoom,animate,trip ? .002 : zoomMin)
    this.fitted={line,trip}
  }
  zoom(k:number,sx=this.center.x,sy=this.center.y){
    const v=this.v,old=v.z
    this.animation=undefined
    this.fitted=undefined
    v.z=clamp(v.z*k,Math.min(old,zoomMin),zoomMax)
    v.x+=(sx-v.cx)*(1/old-1/v.z);v.y+=(sy-v.cy)*(1/old-1/v.z)
    this.bound();this.invalidate()
  }
  private bound(){
    this.v.x=clamp(this.v.x,-24700,22300);this.v.y=clamp(this.v.y,-21000,18000)
  }
  private input(){
    const canvas=this.overlay
    const at=(ev:PointerEvent|MouseEvent|WheelEvent)=>{const r=canvas.getBoundingClientRect();return {x:ev.clientX-r.left,y:ev.clientY-r.top}}
    canvas.onwheel=ev=>{
      ev.preventDefault()
      const {x,y}=at(ev)
      this.zoom(Math.exp(-clamp(ev.deltaY*(ev.deltaMode===1?20:1),-400,400)*.00165),x,y)
    }
    canvas.onpointerdown=ev=>{
      const p=at(ev)
      canvas.setPointerCapture(ev.pointerId)
      this.animation=undefined;this.pointers.set(ev.pointerId,p);this.click=p
      this.pinch=0;this.hideTip()
      canvas.style.cursor='grabbing'
    }
    canvas.onpointermove=ev=>{
      const p=at(ev),last=this.pointers.get(ev.pointerId)
      if(!last){this.hover(p.x,p.y);return}
      this.pointers.set(ev.pointerId,p)
      if(this.pointers.size>1){
        this.click=undefined
        const [a,b]=[...this.pointers.values()]
        const dist=Math.hypot(a.x-b.x,a.y-b.y)
        if(this.pinch>0)this.zoom(dist/this.pinch,(a.x+b.x)/2,(a.y+b.y)/2)
        this.pinch=dist
      }else{
        if(this.click&&Math.hypot(this.click.x-p.x,this.click.y-p.y)<4)return
        this.click=undefined
        this.fitted=undefined
        this.v.x-=(p.x-last.x)/this.v.z;this.v.y-=(p.y-last.y)/this.v.z
        this.bound()
      }
      this.moving=true;this.invalidate()
    }
    canvas.onpointerup=ev=>{
      this.pointers.delete(ev.pointerId)
      canvas.style.cursor='grab'
      if(!this.pointers.size){
        this.moving=false;this.invalidate()
        const p=this.click;this.click=undefined
        if(p){
          const hit=this.hit(p.x,p.y,ev.pointerType==='touch'?6:1)
          if(hit){
            this.hideTip()
            if(hit.train)this.onPick(hit)
            else this.onStation(hit)
          }else{
            const last=this.lastTap
            if(last&&performance.now()-last.t<370&&Math.hypot(p.x-last.x,p.y-last.y)<20)this.zoom(1.63,p.x,p.y)
            else this.onBlank()
            this.lastTap={...p,t:performance.now()}
          }
        }
      }
    }
    canvas.onpointerleave=()=>this.hideTip()
    canvas.onpointercancel=()=>{this.pointers.clear();this.click=undefined;this.moving=false;this.invalidate()}
  }
  private hit(x:number,y:number,extra:number){
    let best:Hit|undefined,score=Infinity
    for(const p of [...this.trainHits,...this.hits]){
      const d=Math.hypot(p.x-x,p.y-y)
      if(d>p.r+extra)continue
      const value=d-(p.train?1:0)-(p.line===this.selected.line?1.5:0)
      if(value<score){best=p;score=value}
    }
    if(best)return best
    return this.texts.find(t=>t.hit&&inBox(t,x,y))?.hit
  }
  private hideTip(){this.lastHover='';this.tooltip.hidden=true}
  private hover(x:number,y:number){
    const hit=this.hit(x,y,2)
    this.overlay.style.cursor=hit?'pointer':'grab'
    if(!hit){this.hideTip();return}
    const {line,index,train}=hit
    const name=lineName(line.code),sep=tr('　',' · ')
    const call=this.planned(line,index)
    const msg=train?[name,train.number,serviceType(train.type),tr(train.destination+'行','to '+place(train.destination)),train.basis==='live'?tr('実データ','Live'):tr('推定','Estimated')].join(sep):
      [displayCode(line.stops[index].code),stationName(line.stops[index]),name,call==='pass'?tr('通過','Pass'):call?tr('停車','Stop'):''].filter(Boolean).join(sep)
    if(msg!==this.lastHover){
      this.tooltip.textContent=msg;this.tooltip.hidden=false;this.lastHover=msg
    }
    this.tooltip.style.left=clamp(x+13,6,this.v.w-this.tooltip.offsetWidth-12)+'px'
    const height=this.tooltip.offsetHeight
    this.tooltip.style.top=(y>height+20?y-height-13:y+16)+'px'
  }
  private xy(p:{x:number;y:number}){
    const {x,y,z,cx,cy}=this.v
    return {x:cx+(p.x-x)*z,y:cy+(p.y-y)*z}
  }
  private inView(x:number,y:number,pad=20){return x>-pad&&y>-pad&&x<this.v.w+pad&&y<this.v.h+pad}
  private marker(){
    const s=this.selected
    return this.xy(s.train?pointAt(s.line.path,position(s.train,s.line,(Date.now()-this.feedTime)*.001)):s.line.stops[s.start])
  }
  private paint(){
    const v=this.v, c=this.base.getContext('2d',{alpha:false})!
    c.setTransform(v.ratio,0,0,v.ratio,0,0)
    this.city.draw(c,v,this.moving||!!this.animation)
    const active=this.selected.line
    const isFocus=(line:Line)=>line===active||mainCode(line.code)===mainCode(active.code)
    const z=v.z
    const thickness=clamp(Math.pow(z/.077,.36),.53,2.25)
    const others=[...this.lines.keys()].filter(l=>l!==active)
    const all=[...others,active]
    const preview=!!this.selected.service&&z<.027
    const alpha=(line:Line)=>isFocus(line)?1:this.solo?.115:preview?.33:.83
    c.save()
    c.translate(v.cx-v.x*z,v.cy-v.y*z);c.scale(z,z);c.lineCap='round';c.lineJoin='round'
    for(const line of all){
      const p=this.lines.get(line)!
      const w=(isFocus(line)?5.3:3.55)*thickness/z
      c.globalAlpha=alpha(line)
      c.lineWidth=w+2.65*thickness/z;c.strokeStyle='#080f18';c.stroke(p)
      c.lineWidth=w;c.strokeStyle=line.color
      if(isFocus(line)){
        c.shadowBlur=10*v.ratio;c.shadowColor=line.color+'70'
        c.stroke(p);c.shadowBlur=0
      }else c.stroke(p)
    }
    c.restore()
    this.hits=[];this.texts=[]
    // Reserve the actual control rectangles, including a translated or
    // collapsed journey card. Their dimensions change with the locale.
    const bounds=this.overlay.getBoundingClientRect()
    for(const el of document.querySelectorAll<HTMLElement>('#card,#search,#expand,#railbar,#map-zoom,#map-flags,#map-key,#map-footer')){
      const r=el.getBoundingClientRect()
      if(r.width&&r.height)this.texts.push([r.x-bounds.x,r.y-bounds.y,r.width,r.height])
    }
    const dots:{x:number;y:number;big:boolean}[]=[]
    for(const line of all){
      if((this.solo||preview)&&!isFocus(line))continue
      line.stops.forEach((s,index)=>{
        const {x,y}=this.xy(s)
        if(!this.inView(x,y))return
        this.hits.push({x,y,line,index,r:9})
        const big=(this.countNames.get(s.name)!>1||hubs.has(s.name)||index===0||index===line.stops.length-1)
        if(!big&&z<.029&&!isFocus(line))return
        const focus=isFocus(line)
        const call=this.planned(line,index)
        const size=call==='pass'?3.9:(big?4.95:3.55)*clamp(thickness,.7,1.4)+(focus?1:0)+(call?1:0)
        if(!focus&&dots.some(a=>Math.hypot(a.x-x,a.y-y)<4))return
        stationGlyph(c,x,y,size)
        c.fillStyle=call==='pass'?'#101822':big||focus?'#f9fbff':'#17202c';c.fill()
        c.strokeStyle=focus?'#201809':'#0c1219';c.lineWidth=1.7;c.stroke()
        if(call==='pass'){
          c.fillStyle='#d1dae6';c.fillRect(x-2.4,y-.8,4.8,1.6)
        }else if(!big&&!focus){
          stationGlyph(c,x,y,size-.45);c.lineWidth=1.5;c.strokeStyle=line.color;c.stroke()
        }else if(focus||z>.12){
          stationGlyph(c,x,y,size*.47);c.fillStyle=line.color;c.fill()
        }
        dots.push({x,y,big})
      })
    }
    this.mark=this.marker()
    const markerWidth=Math.max(116,this.pinWidth+10)
    this.texts.push([this.mark.x-markerWidth/2,this.mark.y-69,markerWidth,84])
    if(this.player){
      const p=this.xy(pointAt(this.player.line.path,this.player.d))
      this.texts.push([p.x-40,p.y-53,80,70])
    }
    const order=(a:Candidate)=>a.priority+(a.line===active?16:0)+(this.planned(a.line,a.index)==='stop'?18:0)
    const sorted=[...this.candidates].sort((a,b)=>order(b)-order(a))
    const seen=new Set<string>()
    const dotBoxes:Box[]=dots.map(s=>[s.x-5,s.y-5,10,10])
    if(this.labels){
      for(const {line,stop,index,priority} of sorted){
        if((this.solo||preview)&&!isFocus(line))continue
        if(seen.has(stop.name))continue
        const {x,y}=this.xy(stop)
        if(!this.inView(x,y,10))continue
        const focus=line===active,big=priority>=10,med=priority>=2
        if(!focus&&z<.037&&!big)continue
        if(!focus&&z<.064&&!med)continue
        if(!big&&z<.027&&this.planned(line,index)!=='stop')continue
        const fontSize=(big?14:focus?12.8:med?12:11.4)+(z>.116?1:0)
        c.font=(big||focus?'700 ':'550 ')+fontSize+'px '+labelFont
        const caption=stationName(stop)
        const w=c.measureText(caption).width+3,h=fontSize+3
        const opts:Box[]=[[x+10,y-h/2,w,h],[x-w-10,y-h/2,w,h],[x-w/2,y-h-10,w,h],[x-w/2,y+10,w,h],
          [x+8,y-h-7,w,h],[x-w-8,y-h-7,w,h],[x+8,y+7,w,h],[x-w-8,y+7,w,h]]
        const candidates=opts.filter(b=>!this.texts.some(r=>collision(b,r,5))&&!dotBoxes.some(r=>collision(b,r,1)))
        if(!candidates.length)continue
        const box=candidates.find(([bx,by])=>bx>=2&&by>=2&&bx+w<=v.w-2&&by+h<=v.h-2)
        if(!box)continue
        if(!med&&!focus&&z<.092&&this.texts.some(r=>collision(r,box,14)))continue
        c.textAlign='left';c.textBaseline='middle';c.lineJoin='round'
        c.strokeStyle='#101721';c.lineWidth=4
        c.strokeText(caption,box[0]+1,box[1]+h/2+.5)
        const call=this.planned(line,index)
        c.fillStyle=call==='pass'?'#b0bfd1':call?'#ffe19a':big?'#f5f7fa':focus?'#ffdfa0':med?'#cdd6de':'#a3b0bd'
        c.fillText(caption,box[0]+1,box[1]+h/2+.5)
        seen.add(stop.name)
        this.texts.push(Object.assign(box,{hit:{line,index}}))
      }
      for(const [name,en,wx,wy] of landmarks){
        const caption=tr(name,en)
        const {x,y}=this.xy({x:wx,y:wy})
        c.font='500 11px '+labelFont
        const width=c.measureText(caption).width+3
        const bx:Box=[x-width/2,y-7,width,14]
        if(z<.063||this.texts.some(o=>collision(o,bx,4))||dotBoxes.some(o=>collision(o,bx,3)))continue
        c.textAlign='center';c.textBaseline='middle'
        c.fillStyle=name.includes('湾')||name.includes('川')?'#6484a5':'#5f887f';c.fillText(caption,x,y)
        this.texts.push(bx)
      }
    }
    const m=[10,20,50,100,200,500,1000,2000,5000].find(d=>d*z>49)??5000
    const scale=document.getElementById('scale')
    if(scale){scale.style.width=norm(m*z)+'px';scale.textContent=m>=1000?m/1000+' km':m+' m'}
    this.unclean=false
  }
  private animate(time:number){
    const v=this.v, c=this.overlay.getContext('2d')!,now=Date.now()
    c.setTransform(v.ratio,0,0,v.ratio,0,0);c.clearRect(0,0,v.w,v.h)
    this.trainHits=[]
    const s=this.selected
    const age=(now-this.feedTime)*.001
    if(this.trains!=='off')for(const t of this.feed){
      const line=this.network[t.line]
      if(!line||!line.stops[t.from]||s.train?.id===t.id||t.to!==null&&!line.stops[t.to])continue
      const live=t.basis==='live',focus=t.line===s.line.code
      if(!live&&this.trains==='live'||this.solo&&!focus)continue
      const at=pointAt(line.path,position(t,line,age))
      const p=this.xy(at)
      const angle=at.angle+(t.dir>0?0:Math.PI)
      const offset=t.to===null?16:v.z>.15?7:0
      const x=p.x+Math.sin(angle)*offset,y=p.y-Math.cos(angle)*offset
      if(!this.inView(x,y))continue
      if(v.z<.045&&!focus)continue
      if(v.z<.11&&!live&&!focus)continue
      if((!focus&&v.z<.09||!live&&!focus)&&t.to===null)continue
      const bounds:Box=[x-8,y-8,16,16]
      if(this.texts.some(b=>collision(b,bounds)))continue
      if(this.trainHits.some(h=>(h.x-x)**2+(h.y-y)**2<(focus?21:v.z<.12?47:24)**2))continue
      if(!focus&&v.z<.13&&!live&&this.hits.some(h=>Math.hypot(h.x-x,h.y-y)<10))continue
      if(offset>10){
        c.beginPath();c.moveTo(p.x,p.y);c.lineTo(x,y)
        c.strokeStyle='#d7e5f599';c.lineWidth=1.4;c.stroke()
      }
      c.save();c.translate(x,y);c.rotate(angle);c.lineJoin='round'
      const scale=focus?1.07:live?1:.87
      c.scale(scale,scale)
      c.beginPath();c.moveTo(8,0);c.lineTo(-5,4.6);c.lineTo(-3,0);c.lineTo(-5,-4.6);c.closePath()
      c.lineWidth=4.4;c.strokeStyle='#0d111a';c.stroke()
      c.fillStyle=live?'#f7fcff':'#11151e';c.fill()
      c.lineWidth=1.65;c.strokeStyle=live?line.color:focus?'#ffc052':line.color;c.stroke()
      c.restore()
      this.trainHits.push({x,y,index:t.from,train:t,line,r:10})
    }
    const {x,y}=this.mark=this.marker()
    let overlaps=false
    if(this.player){
      const a=pointAt(this.player.line.path,this.player.d)
      const pos=this.xy(a)
      overlaps=Math.hypot(pos.x-x,pos.y-y)<50
      c.save()
      c.translate(pos.x,pos.y)
      c.shadowColor='#081119';c.shadowBlur=12
      c.fillStyle='#3ddede';c.strokeStyle='#f5ffff';c.lineWidth=2.2
      c.beginPath();c.arc(0,0,13,0,Math.PI*2);c.fill();c.stroke()
      c.shadowBlur=0
      c.fillStyle='#071820';c.fillRect(-37,-49,74,28)
      c.fillStyle='#83fcff';c.textAlign='center';c.textBaseline='middle';c.font='720 12px '+labelFont
      c.fillText(tr('自車位置','Your train'),0,-35)
      c.rotate(a.angle+(this.player.dir>0?0:Math.PI))
      c.fillStyle='#0b2540';c.beginPath();c.moveTo(8,0);c.lineTo(-6,6);c.lineTo(-4,0);c.lineTo(-6,-6);c.fill()
      c.restore()
    }
    const halfWidth=this.pinWidth/2+8
    const needsSpace=y>v.h-(v.w<740&&!this.compactLandscape?500:275)
    const reserve=needsSpace&&x<v.w-54?50:0
    const dx=halfWidth&&x>=0&&x<=v.w?clamp(x,halfWidth,v.w-halfWidth-reserve)-x:0
    this.label.style.transform='translate3d('+norm(x+dx)+'px,'+norm(y)+'px,0)'
    this.label.style.setProperty('--pin-shift',-norm(dx)+'px')
    this.label.hidden=overlaps||!this.inView(x,y,90)
    if(this.label.hidden)return
    const r=13+Math.sin(time*.002)*1.25
    c.shadowColor=s.line.color;c.shadowBlur=15*v.ratio
    stationGlyph(c,x,y,r+3)
    c.fillStyle=s.line.color+'47';c.fill()
    c.shadowBlur=0
    c.beginPath();c.roundRect(x-12,y-12,24,24,5);c.fillStyle='#fff';c.fill()
    drawMark(c,s.line.code,x,y,10.45,s.line.color)
  }
  private tick=(time:number)=>{
    requestAnimationFrame(this.tick)
    this.drawFrame(time)
  }
  private drawFrame(time:number){
    if(this.paused||!this.v.w||document.hidden)return
    if(this.animation){
      const a=this.animation,t=smoothstep(0,430,time-a.time)
      this.v.x=mix(a.from.x,a.to.x,t);this.v.y=mix(a.from.y,a.to.y,t);this.v.z=mix(a.from.z,a.to.z,t)
      this.invalidate()
      if(t>=1)this.animation=undefined
    }
    const dirty=this.unclean
    if(dirty)this.paint()
    if(dirty||time-this.clock>65){this.animate(time);this.clock=time}
  }
}
