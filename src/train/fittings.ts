import {emergency,fullPower} from '../mascon.ts'
import {CoachMesh,alloy,board,chrome,control,desk,flatAt,gel,light,rail,rubber,sides,sticker,topAt,trim,type Surface,type V} from './geometry'
import {notchScale,placard} from './printing'

// Location of the stem at the slot, relative to the cab centreline, floor and nose.
export const masterGate={x:-.014,y:.73,neutral:.9,pitch:.0145} as const

export function cabFittings(m:CoachMesh,x:number,z:number,b:number,d:number) {
  const base=b+.711
  // Deep textured hood, light bar, and trim on both sides of the displays.
  m.housing(desk,0x363d3c,[x,b+1.104,z+.565],[1.234,.035,.156],.011,'y')
  m.housing(rubber,0x21282a,[x,b+1.098,z+.639],[1.232,.019,.021],.007)
  for(const side of sides) {
    const edge=x+side*.593
    const p:V[]=[[edge,b+.738,z+.693],[edge,b+1.093,z+.537],[edge,b+1.093,z+.621],[edge,b+.755,z+.745]]
    m.quad(desk,0x29302f,p[0],p[1],p[2],p[3])
    m.tube(trim,0x5a6261,p,.0048,6,true)
    const layer=(offset:number):Surface=>(u,v)=>[edge-side*.028+u,b+.917+v,z+.645-.409*v+offset]
    m.round(control,0x322f2a,layer(.005),0,0,.032,.202,.006)
    for(let i=0;i<5;i++) {
      const v=-.074+i*.036
      m.rod(trim,0x121416,layer(.006)(0,v),layer(.011)(0,v),.0114,9)
      m.rod(i===3?light:gel,i===3?0xffb22e:0x52574d,layer(.01)(0,v),layer(.014)(0,v),.0082,9)
    }
  }
  // A printed station sequence in a spring-loaded document holder.
  const px=x+d*.805,pz=z+.661
  const doc=(layer:number):Surface=>(u,v)=>[px+u,b+.922+v,pz+d*u*.275-v*.145+layer]
  m.round(desk,0x252a2d,doc(.002),0,0,.281,.348,.013)
  m.ring(alloy,0x919395,doc(.006),0,0,.277,.344,.012,.006,doc(.012))
  m.round(desk,0x474d4b,doc(.009),0,0,.268,.331,.007)
  m.sticker(board,placard.runSheet,doc(.014),0,-.004,.234,.298)
  m.rod(trim,0x535552,doc(.02)(-.04,.147),doc(.02)(.04,.147),.0114,10)
  m.rod(chrome,0xd1cfbf,doc(.028)(-.034,.141),doc(.028)(.034,.141),.0051,9)
  for(const k of sides){
    m.rod(alloy,0x777c80,doc(.004)(k*.113,-.131),[px+k*.099,b+.703,pz+.021],.008,7)
    m.rod(chrome,0xbcbcaf,doc(.011)(k*.122,-.148),doc(.014)(k*.122,-.148),.004,7)
  }
  m.rod(control,0x28587c,doc(.024)(.115,-.08),doc(.024)(.115,.092),.0058,8)
  m.rod(alloy,0xb8b5aa,doc(.024)(.115,-.095),doc(.024)(.115,-.08),.0013,7,.0058)
  m.rod(trim,0x454b50,doc(.024)(.115,.087),doc(.024)(.115,.12),.0068,8)
  // The longer brake range puts neutral two pitches behind the centre of the slot.
  const gate=masterGate,mid=z+gate.neutral+(emergency+fullPower)*gate.pitch/2,slot=x+gate.x
  m.housing(control,0x3e4748,[x-.053,b+.713,mid],[.2,.018,.274],.012,'y')
  m.housing(rubber,0x101517,[slot,b+.721,mid],[.065,.01,.25],.012,'y')
  for(const s of sides)m.box(rail,0x94948e,[slot+s*.034,b+.724,mid],[.003,.004,.235])
  // Keep the notch labels to the left of the grip from the driver's eye point.
  m.housing(trim,0x606568,[x-.113,b+.723,mid],[.063,.008,.23],.006,'y')
  m.sticker(sticker,placard.notch,topAt(b+.7275),x-.113,mid,.054,-gate.pitch*notchScale.length)
  for(const s of sides)for(const t of sides)m.rod(alloy,0x979890,
    [x-.053+s*.087,b+.721,mid+t*.124],[x-.053+s*.087,b+.725,mid+t*.124],.004,7)
  m.sticker(board,placard.turnLabel,topAt(base+.006),x-.393,z+.783,.172,-.038)
  m.sticker(board,placard.buttonLabel,topAt(base+.006),x-.264,z+.931,.203,-.036)
  m.sticker(board,placard.lockLabel,flatAt(z+1.023),x-.307,b+.602,.217,.037)
  m.sticker(board,placard.safety,flatAt(z+.652),x-.277,b+1.101,.11,.021)
  m.sticker(board,placard.register,flatAt(z+.652),x+.456,b+1.102,.079,.028)
  // Detented rotary selector base, metal rings around the toggles and buttons.
  m.housing(trim,0x202628,[x-.396,base+.006,z+.881],[.09,.016,.141],.009,'y')
  for(let i=0;i<4;i++)m.box(rail,0x73756c,[x-.423,base+.018,z+.827+i*.032],[.016,.003,.006])
  for(const offset of [-.197,-.258,-.319]){
    const xx=x+offset
    m.rod(chrome,0x999997,[xx,base+.001,z+.821],[xx,base+.011,z+.821],.027,14)
    m.rod(rubber,0x191c1e,[xx,base+.009,z+.821],[xx,base+.016,z+.821],.022,14)
    m.rod(gel,offset===-.197?0x477d58:offset===-.319?0xb53124:0x525455,[xx,base+.024,z+.821],[xx,base+.026,z+.821],.016,14,.014)
  }
  for(let j=0;j<8;j++){
    const v=x+.138+j*.051,zz=z+.879
    m.rod(alloy,0x9e9d97,[v,base+.008,zz],[v,base+.02,zz],.012,9,.011)
    m.rod(trim,0x525454,[v,base+.018,zz],[v,base+.021,zz],.009,9)
  }
  // Removable faceplates, recessed loudspeaker slots and a stepped front lip.
  m.box(trim,0x4f5450,[x,b+.664,z+1.023],[1.175,.003,.004])
  for(const k of [-.489,-.094,.059,.54]) {
    m.box(rubber,0x252a29,[x+k,b+.711,z+.869],[.002,.004,.246])
    m.box(rubber,0x24282b,[x+k,b+.613,z+1.023],[.002,.121,.002])
  }
  for(let j=0;j<5;j++)m.box(rubber,0x1b2223,[x+.176,b+.575+j*.014,z+1.022],[.111,.005,.003])
  for(const k of [-.454,-.118,.084,.518]){
    for(const zz of [z+.766,z+.982]) {
      m.rod(chrome,0xbcbcb2,[x+k,base-.007,zz],[x+k,base+.002,zz],.0067,9)
      m.box(rubber,0x282d2b,[x+k,base+.0023,zz],[.009,.001,.0014])
    }
  }
}
