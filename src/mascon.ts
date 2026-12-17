const up={label:'↑ / W',icon:'ChevronsUp',codes:['ArrowUp','KeyW']} as const
const down={label:'↓ / S',icon:'ChevronsDown',codes:['ArrowDown','KeyS']} as const
export const driveKeys={down:{power:down,brake:up},up:{power:up,brake:down}}

export function notchStep(code:string,powerKey:keyof typeof driveKeys){
  const {power,brake}=driveKeys[powerKey]
  if(power.codes.some(key=>key===code))return 1
  if(brake.codes.some(key=>key===code))return -1
  return 0
}

// The gate always runs from emergency at the top to full power at the bottom.
export const emergency=-9,fullPower=5
const steps=fullPower-emergency
export const notchCode=(n:number)=>n===emergency?'EB':n<0?'B'+(-n):n>0?'P'+n:'N'
export const notchPosition=(notch:number)=>(notch-emergency)/steps
function detent(raw:number,current?:number){
  // Keep a small dead band on either side of a midpoint while dragging.
  if(current!==undefined&&Math.abs(raw-current)<.62)return current
  return Math.max(emergency,Math.min(fullPower,Math.round(raw)))||0
}
export function notchAt(y:number,height:number,current?:number){
  return detent(emergency+steps*y/height,current)
}

// In perspective the gaps grow towards the driver. Interpolate within the
// two marks under the pointer before applying the same dead band as the HUD.
export function cabNotchAt(y:number,marks:number[],current:number){
  if(y<=marks[0])return emergency
  const i=marks.findIndex(stop=>y<=stop)
  if(i<0)return fullPower
  const fraction=(y-marks[i-1])/(marks[i]-marks[i-1])
  return detent(emergency+i-1+fraction,current)
}
