import type {Course,Platform} from '../course.ts'

// The same rules drive the loading list and the actual walls.
export function stationStyle(line:string,st:Platform){
  const luxury=['銀座','表参道','日本橋','三越前','六本木','日比谷','大手町','新宿三丁目','東京'].includes(st.stop.name)
  const historic=['浅草','田原町','稲荷町','上野','門前仲町','浅草橋'].includes(st.stop.name)
  const metal=['H','M','Z','E','N','I'].includes(line)
  const shibuya=st.stop.code==='G01'
  const wall:'porcelain'|'tile'|'cement'=luxury?'porcelain':historic?'tile':metal?'cement':'tile'
  return {luxury,historic,metal,shibuya,wall}
}

export function platformFinishes(course:Course,start:number,end:number){
  const required=new Set<string>()
  for(const st of course.stations){
    // Include the station batches behind the train and beyond the terminus,
    // including the maximum 120 m overrun before automatic stop recovery.
    if(st.d<start-340||st.d>end+740+120)continue
    const style=stationStyle(course.line.code,st)
    required.add(style.wall)
    if(style.shibuya)required.add('porcelain') // the arch above the platforms
  }
  return required
}
