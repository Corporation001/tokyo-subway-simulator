/** Local, prefiltered OpenFreeMap vector tiles. See public/data/README.md for licences. */
import {cityPages} from './city-tiles.ts'

export async function unzip(file:string){
  const res=await fetch(file)
  if(!res.ok||!res.body)throw new Error('地図を読み込めませんでした')
  return new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
}
type Tile={x:number;y:number;size:number;read:()=>Int16Array;paths?:Map<number,Path2D>}
const scale=6378137*Math.cos(35.68*Math.PI/180)
const originX=scale*(Math.PI+139.75*Math.PI/180)
const originY=scale*(Math.PI-Math.asinh(Math.tan(35.68*Math.PI/180)))
async function loadTiles(z:number){
  const pages=cityPages(new Uint8Array(await unzip('/data/city'+z+'-delta.bin')))
  const size=2*Math.PI*scale/(1<<z)
  return pages.map(tile=>{
    if(tile.z!==z)throw Error('Invalid city tile')
    return {x:tile.x*size-originX,y:tile.y*size-originY,size,read:tile.read}
  })
}
function pathsFor(raw:Int16Array){
  const paths=new Map<number,Path2D>()
  let off=4
  for(let k=0;k<raw[3];k++){
    const kind=raw[off++],count=raw[off++]&65535,p=new Path2D()
    paths.set(kind,p)
    for(let n=0;n<count;n++){
      const l=raw[off++]
      p.moveTo(raw[off++],raw[off++])
      for(let j=1;j<l;j++)p.lineTo(raw[off++],raw[off++])
      if(kind<=3||kind===5)p.closePath()
    }
  }
  return paths
}
const colors=['#111821','#181f29','#152b28','#1b2530','#2a3847','#102d46','#102d46',
  '#37414d','#1f2a35','#283441','#34404d','#394555']
const widths=[0,0,0,0,.55,0,1.9,1.1,.58,.85,1.3,1.9]
export type Viewport={x:number;y:number;z:number;w:number;h:number;cx:number;cy:number;ratio:number}
export class City {
  layers=new Map<number,Tile[]>()
  private atlas=document.createElement('canvas')
  private last?:Viewport
  private drawTimer=0
  private invalid=true
  private enabled=true
  private redraw:()=>void
  constructor(invalidate:()=>void){this.redraw=invalidate;void this.load()}
  releaseCanvas(){
    window.clearTimeout(this.drawTimer)
    this.atlas.width=this.atlas.height=0
    // Keep only the compact vector data. Recreate visible paths on return.
    for(const layer of this.layers.values())for(const tile of layer)tile.paths=undefined
    this.last=undefined;this.invalid=true
  }
  set visible(v:boolean){this.enabled=v;this.invalid=true;this.redraw()}
  get visible(){return this.enabled}
  private async load(){
    for(const z of [11,13]){
      try{
        const tiles=await loadTiles(z)
        this.layers.set(z,tiles)
        this.invalid=true;this.redraw()
      }catch(e){console.warn('city tiles',e)}
    }
  }
  private paint(v:Viewport){
    const {x,y,z,cx,cy,ratio}=v, w=this.atlas.width=Math.round((v.w+400)*ratio), h=this.atlas.height=Math.round((v.h+400)*ratio)
    const ctx=this.atlas.getContext('2d',{alpha:false})!
    const m=ratio*z,ox=(cx+200)*ratio-x*m,oy=(cy+200)*ratio-y*m
    ctx.fillStyle=colors[0];ctx.fillRect(0,0,w,h)
    const draw=(tile:Tile)=>{
      const ts=tile.size*m,tx=ox+tile.x*m,ty=oy+tile.y*m
      if(tx>w||ty>h||tx+ts<0||ty+ts<0)return
      tile.paths??=pathsFor(tile.read())
      ctx.save();ctx.beginPath();ctx.rect(Math.floor(tx),Math.floor(ty),Math.ceil(tx+ts)-Math.floor(tx),Math.ceil(ty+ts)-Math.floor(ty));ctx.clip()
      ctx.fillStyle=colors[0];ctx.fillRect(Math.floor(tx),Math.floor(ty),Math.ceil(ts)+1,Math.ceil(ts)+1)
      const scale=ts/4096
      ctx.setTransform(scale,0,0,scale,tx,ty)
      ctx.lineJoin='round'
      for(const k of [1,2,3,4,5,6,8,9,10,11,7]){
        const p=tile.paths.get(k)
        if(!p)continue
        if(!widths[k]){ctx.fillStyle=colors[k];ctx.fill(p,'evenodd')}
        else{
          if(k===8&&z<.038)continue
          ctx.strokeStyle=colors[k]
          ctx.lineWidth=widths[k]*ratio/scale*Math.min(2.1,Math.max(.82,Math.pow(z/.075,.35)))
          if(k===7||k===4)ctx.setLineDash([3*ratio/scale,3*ratio/scale])
          ctx.stroke(p)
          if(k===7||k===4)ctx.setLineDash([])
        }
      }
      ctx.restore()
    }
    for(const tile of this.layers.get(11)||[])draw(tile)
    if(z>.032)for(const tile of this.layers.get(13)||[])draw(tile)
    this.invalid=false;this.last={...v}
  }
  draw(ctx:CanvasRenderingContext2D,v:Viewport,moving:boolean){
    ctx.fillStyle=colors[0];ctx.fillRect(0,0,v.w,v.h)
    if(!this.enabled)return
    const last=this.last
    const dz=last?v.z/last.z:1
    if(this.invalid||!last||last.w!==v.w||last.h!==v.h||Math.abs(last.x-v.x)*v.z>178||
      Math.abs(last.y-v.y)*v.z>178||dz<.8||dz>1.42||(!moving&&Math.abs(dz-1)>.012)){
      this.paint(v)
    }
    if(moving&&dz!==1){
      window.clearTimeout(this.drawTimer)
      this.drawTimer=window.setTimeout(()=>this.redraw(),120)
    }
    const p=this.last!,k=v.z/p.z
    ctx.drawImage(this.atlas,v.cx-(p.cx+200)*k+(p.x-v.x)*v.z,
      v.cy-(p.cy+200)*k+(p.y-v.y)*v.z,(p.w+400)*k,(p.h+400)*k)
  }
}
