/** Lossless build-time packing of the original little-endian city tiles.
 * Each tile is independently readable after gzip. Keep its four 16-bit
 * header words, then byte length and original word count (both uint32).
 * Paths use unsigned varints, coordinates use zigzag deltas per layer. */
export function packCity(words:Int16Array){
  const stream=new Uint8Array(words.length*5)
  const view=new DataView(stream.buffer)
  let i=0,pos=0
  function put(n:number){
    while(n>=128){stream[pos++]=(n&127)|128;n>>>=7}
    stream[pos++]=n
  }
  function coordinate(d:number){put(d>=0?2*d:-2*d-1)}
  while(i<words.length){
    const first=i,base=pos
    for(let k=0;k<4;k++)view.setInt16(base+2*k,words[i++],true)
    pos+=16
    for(let k=0;k<words[first+3];k++){
      put(words[i++])
      const count=words[i++]&65535
      put(count)
      let x=0,y=0
      for(let j=0;j<count;j++){
        const points=words[i++]&65535
        put(points)
        if(!points||i+points*2>words.length)throw Error('Invalid city path')
        for(let p=0;p<points;p++){
          coordinate(words[i]-x);x=words[i++]
          coordinate(words[i]-y);y=words[i++]
        }
      }
    }
    view.setUint32(base+8,pos-base,true)
    view.setUint32(base+12,i-first,true)
  }
  return stream.subarray(0,pos)
}

export function cityPages(stream:Uint8Array){
  const view=new DataView(stream.buffer,stream.byteOffset,stream.byteLength)
  const pages=[]
  for(let base=0;base<stream.length;){
    const end=base+view.getUint32(base+8,true),words=view.getUint32(base+12,true)
    if(end<base+16||end>stream.length||words<4||words>end-base)throw Error('Invalid city tile')
    const z=view.getUint16(base,true),x=view.getUint16(base+2,true),y=view.getUint16(base+4,true)
    const layers=view.getUint16(base+6,true),data=stream.subarray(base+16,end)
    pages.push({z,x,y,read:()=>unpack(data,words,z,x,y,layers)})
    base=end
  }
  return pages
}

function unpack(data:Uint8Array,words:number,z:number,tx:number,ty:number,layers:number){
  const tile=new Int16Array(words)
  tile.set([z,tx,ty,layers])
  let i=4,pos=0
  function get(){
    let n=0
    for(let shift=0;shift<=14&&pos<data.length;shift+=7){
      const b=data[pos++]
      n|=(b&127)<<shift
      if(b<128)return n
    }
    throw Error('Invalid city coordinate')
  }
  const delta=(n:number)=>(n>>>1)^-(n&1)
  for(let k=0;k<layers;k++){
    tile[i++]=get()
    const count=get()
    tile[i++]=count
    let x=0,y=0
    for(let j=0;j<count;j++){
      const points=get()
      tile[i++]=points
      for(let p=0;p<points;p++){
        x+=delta(get());y+=delta(get())
        tile[i++]=x;tile[i++]=y
      }
    }
  }
  if(pos!==data.length||i!==words)throw Error('Invalid city data length')
  return tile
}
