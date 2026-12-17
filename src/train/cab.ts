import {Vector3,Group,Raycaster,type Camera,type Vector2} from 'three'
import {emergency,fullPower} from '../mascon.ts'
import type { TrainSpec } from './fleet'
import {
  CoachMesh, alloy, board, chrome, clamp, control, desk, flatAt, gel, light, monitor, rail, rubber, sideAt, sides, topAt,
  trim, upholstery, type V, type Surface
} from './geometry'
import {placard,screen} from './printing'
import {drivingSide} from './nose'
import {cabFittings,masterGate} from './fittings'
import type {CarSpace} from './shell'

const dark=0x171e24
const stainless=0xc1c7c6
const panel=0x373e43
const ivory=0xd4ceb8
const bolt=0xbcbcb2

const driverX=(f:TrainSpec)=>-f.width*.215*drivingSide(f)
export function cabPosition(f:TrainSpec){
  return new Vector3(driverX(f),f.floor+1.357,-f.length/2+1.631)
}
export function setMasterPosition(lever:Group,f:TrainSpec,notch:number){
  // Local +Z is towards the driver. Anchor the pointer in the slot and tilt
  // the exposed stem along the line from a pivot beneath the desk.
  const travel=clamp(notch,emergency,fullPower)*masterGate.pitch
  lever.position.set(driverX(f)+masterGate.x,f.floor+masterGate.y,-f.length/2+masterGate.neutral+travel)
  lever.rotation.x=Math.atan(travel/.345)
}
// Hit test only on press. Keep the contact point under the finger even when
// looking down at the desk or zoomed in, without moving the rendered train.
export function gripStops(lever:Group,f:TrainSpec,camera:Camera,point:Vector2){
  const ray=new Raycaster()
  ray.setFromCamera(point,camera)
  const hit=ray.intersectObject(lever)[0]
  if(!hit||!lever.parent)return
  const contact=lever.worldToLocal(hit.point)
  if(contact.y<.09)return // stem and index remain available for looking around
  const pose=new Group(),p=new Vector3(),stops:number[]=[]
  for(let n=emergency;n<=fullPower;n++){
    setMasterPosition(pose,f,n)
    pose.updateMatrix()
    p.copy(contact).applyMatrix4(pose.matrix).applyMatrix4(lever.parent.matrixWorld).project(camera)
    if(p.z< -1||p.z>1||(stops.length&&p.y>=stops[stops.length-1]))return
    stops.push(p.y)
  }
  return stops
}
export function masterHandle(m:CoachMesh) {
  // A white index on the moving shoe reads against the fixed graduations.
  m.housing(control,0x34393e,[-.012,-.004,0],[.079,.008,.02],.004,'y')
  m.box(gel,0xffedbf,[-.036,.0005,0],[.028,.001,.006])
  const tip:V=[-.077,-.002,0]
  m.quad(gel,0xffedbf,[-.046,.0015,-.008],[-.046,.0015,.012],tip,tip)
  m.housing(rail,0x929997,[0,.05,0],[.044,.125,.029],.005)
  m.housing(control,dark,[0,.058,.015],[.032,.081,.008],.003)
  m.housing(control,0x3b4042,[0,.103,0],[.061,.059,.05],.009)
  const y=.124
  m.rod(control,0x26292b,[-.066,y,0],[.066,y,0],.025,24)
  for(const d of sides){
    m.rod(rail,0xb7b3a7,[.056*d,y,0],[.061*d,y,0],.026,24)
    m.rod(control,0x34393e,[.065*d,y,0],[.069*d,y,0],.024,24,.021)
    m.rod(trim,0x293039,[.069*d,y,0],[.072*d,y,0],.021,16,.018)
    for(let j=0;j<5;j++){
      const x=d*(.031+j*.005)
      m.rod(control,0x383c3d,[x,y,0],[x+d*.002,y,0],.0257,24,.0257,false)
    }
    m.rod(rail,0x909493,[d*.019,.092,.023],[d*.019,.092,.027],.0036,8)
  }
  m.housing(control,0x565d61,[0,y+.022,.001],[.096,.012,.022],.005,'y')
  m.housing(rail,0xacaeab,[0,y+.025,.001],[.086,.01,.015],.004,'y')
}
/** Slanted monitor bezel, raised screw heads and hardware buttons. */
function instrument(m:CoachMesh,center:number,floor:number,front:number,label:string){
  const face=(dx:number,dy:number,d=0):V=>[center+dx,floor+.908+dy,front+.615-.402*dy+d]
  const layer=(d:number):Surface=>(x,y)=>face(x,y,d)
  m.round(desk,0x121718,layer(.008),0,0,.496,.346,.009)
  m.ring(trim,0x5d6060,layer(.009),0,0,.49,.34,.012,.008,layer(.016))
  m.ring(control,0x202225,layer(.016),0,0,.475,.325,.008,.022,layer(.023))
  m.ring(trim,0x131718,layer(.023),0,0,.431,.281,.004,.008,layer(.018))
  m.card(monitor,screen[label],face(-.208,.133,.018),face(.208,.133,.018),face(.208,-.133,.018),face(-.208,-.133,.018))
  for(const d of sides)for(const v of sides){
    m.rod(rubber,0x0e1113,face(d*.226,v*.148,.021),face(d*.226,v*.148,.024),.0062,10)
    m.rod(alloy,bolt,face(d*.226,v*.148,.023),face(d*.226,v*.148,.025),.0046,8)
    m.rod(rubber,dark,face(d*.226-.0022,v*.148,.025),face(d*.226+.0022,v*.148,.025),.00084,4)
  }
  for(let i=0;i<8;i++){
    const x=-.15+i*.041
    m.housing(control,i===2?0xca9b54:0x6d7376,face(x,-.153,.025),[.029,.012,.008],.002,'z',2)
  }
}
export function driverCab(m:CoachMesh,f:TrainSpec,g:CarSpace,unoccupied=false){
  const b=f.floor,z=-f.length/2,d=drivingSide(f),x=cabPosition(f).x
  const body=f.code==='G'?0x676959:f.code==='N'?0x978c7c:0x5b6265
  const L=x-.614,R=x+.614
  // An equipment pedestal under the console, then a single radiused main fascia.
  m.box(desk,0x343934,[x,b+.376,z+.563],[1.19,.741,.224])
  const crossSection:[number,number][]=[
    [.425,.527],[.975,.527],[1.003,.536],[1.017,.551],[1.021,.664],[1.011,.689],[.993,.705],
    [.737,.707],[.701,.717],[.696,.729],[.537,1.093],[.501,1.11],[.452,1.101],[.437,1.029],[.423,.769]
  ]
  const sidePanel=(a:number)=>crossSection.map(([u,v]):V=>[a,b+v,z+u])
  m.loft(desk,body,sidePanel(L),sidePanel(R),true)
  for(const a of [L,R])m.fill(desk,body,(u,v)=>[a,b+v,z+u],crossSection)
  m.quad(desk,panel,[L+.022,b+.728,z+.692],[R-.022,b+.728,z+.692],[R-.022,b+1.086,z+.545],[L+.022,b+1.086,z+.545])
  m.box(rubber,0x202527,[x,b+1.102,z+.512],[1.244,.029,.071])
  m.box(control,0x333839,[x,b+.665,z+1.021],[1.207,.013,.011])
  if(unoccupied){
    m.box(rubber,0x242a31,[x,b+.819,z+1.594],[.46,.77,.083])
    m.box(desk,0x4b4d4f,[d*(g.half-.298),b+.619,z+.69],[.299,1.19,.481])
    return
  }
  instrument(m,x-.298,b,z,'speed')
  instrument(m,x+.269,b,z,'consist')
  m.box(desk,0x191f22,[x-.013,b+.864,z+.658],[.053,.182,.039])
  for(let j=0;j<6;j++){
    const y=b+.927-j*.024
    m.box(j===0||j===4?light:control,[0x72e8a3,0x382e21,0x544f3b,0x3c2826,0xe3a94c,0x131e27][j],[x-.013,y,z+.68],[.032,.011,.007])
  }
  // Throttle scale and instrument legends occupy the shallow horizontal shelf.
  const base=b+.711
  cabFittings(m,x,z,b,d)
  m.sticker(board,placard.cabStrip,topAt(base+.003),x+.315,z+.846,.411,-.126)
  for(let j=0;j<8;j++){
    const v=x+.138+j*.051,zz=z+.879
    m.box(rubber,0x262b2c,[v,base+.006,zz],[.035,.009,.031])
    const color=j===2?0xab2c1e:j===4?0x2c9945:0xe4e3d2
    m.rod(control,color,[v,base+.013,zz],[v,base+.039,zz+(j%3===0?.009:-.008)],.009,7)
  }
  for(const a of [L+.038,R-.038]){
    for(const zz of [z+.763,z+.976])m.rod(chrome,bolt,[a,base-.004,zz],[a,base+.002,zz],.007,6)
    m.rod(trim,bolt,[a,b+.605,z+1.01],[a,b+.605,z+1.02],.009,7)
  }
  for(let j=0;j<3;j++){
    const p=x-.197-j*.061
    m.rod(trim,0x202323,[p,base,z+.821],[p,base+.014,z+.821],.024,10)
    m.rod(control,[0x379764,0x454947,0xaf3528][j],[p,base+.012,z+.821],[p,base+.025,z+.821],.017,10)
  }
  m.box(rubber,dark,[x-.397,base+.023,z+.875],[.037,.054,.106])
  m.rod(trim,0x383939,[x-.396,base+.015,z+.844],[x-.396,base+.091,z+.866],.011,8)
  m.rod(rubber,0x21292c,[x-.429,base+.091,z+.866],[x-.358,base+.091,z+.866],.014,9)
  m.rod(control,0xe8dcc4,[x+.321,b+.613,z+1.015],[x+.321,b+.613,z+1.032],.021,10)
  m.rod(control,0xe8dcc4,[x+.391,b+.613,z+1.015],[x+.391,b+.613,z+1.032],.021,10)
  // Driver's seat, under-console pedals and a gooseneck public-address microphone.
  m.box(desk,0x525a5b,[x,b+.219,z+1.47],[.314,.444,.318])
  m.box(upholstery,0x263b50,[x,b+.468,z+1.466],[.472,.101,.429])
  m.box(upholstery,0x253749,[x,b+.755,z+1.713],[.473,.574,.082])
  m.box(upholstery,0x283e51,[x,b+1.062,z+1.711],[.392,.115,.08])
  m.box(rubber,0x172124,[x,b+.069,z+.871],[.673,.074,.291])
  for(const a of sides)m.box(desk,0x5f6361,[x+a*.103,b+.124,z+.897],[.127,.037,.142])
  const mic=x+.551*d
  m.housing(rubber,0x202526,[mic,b+.742,z+.966],[.077,.043,.068],.009,'y')
  m.tube(rail,stainless,[[mic,b+.754,z+.966],[mic,b+.86,z+.953],[mic-d*.019,b+.933,z+.895],[mic-d*.047,b+.953,z+.823]],.0075,8)
  m.rod(trim,0x25272a,[mic-d*.047,b+.953,z+.823],[mic-d*.065,b+.961,z+.793],.014,9)
  for(let i=0;i<5;i++)m.rod(trim,0x656668,[mic-d*(.046+i*.003),b+.953+i*.001,z+.823-i*.005],[mic-d*(.047+i*.003),b+.954+i*.001,z+.822-i*.005],.0146,9)
  // Auxiliary cabinet, grab rails and folded evacuation ladder alongside the desk.
  const a=d*(g.half-.284)
  m.box(desk,0x8b8678,[a,b+.657,z+.628],[.309,1.288,.511])
  m.box(control,0x333a40,[a,b+1.015,z+.898],[.284,.39,.032])
  m.sticker(board,placard.status,flatAt(z+.918),a,b+1.077,.26,.132)
  for(let i=0;i<4;i++)m.rod(control,i===2?0x9a1a14:0x9c9c97,[a+(i-1.5)*.057,b+.95,z+.917],[a+(i-1.5)*.057,b+.95,z+.947],.013,7)
  for(const q of [.212,.735])m.rod(rail,stainless,[d*q,b+.049,z+.397],[d*q,b+.846,z+.397],.023,8)
  for(let i=0;i<5;i++)m.box(alloy,0xa6abb0,[d*.474,b+.115+i*.148,z+.416],[.52,.042,.052])
  for(const q of [.321,.618])m.box(control,0xcfab29,[d*q,b+.396,z+.465],[.032,.674,.024])
  const left=-d*(g.half-.138)
  const intercomZ=z+1.013
  m.housing(desk,0xa4a190,[left,b+1.071,intercomZ],[.052,.807,.371],.021,'x')
  m.housing(trim,0x383d3d,[left+d*.039,b+1.019,intercomZ],[.036,.381,.206],.016,'x')
  m.housing(desk,0xabae9e,[left+d*.058,b+1.019,intercomZ],[.011,.349,.189],.009,'x')
  m.housing(rubber,0x21262a,[left+d*.067,b+1.022,intercomZ+.042],[.016,.299,.091],.012,'x')
  const handset=(p:number,q:number):V=>[left+d*p,b+1.023+q,intercomZ+.044]
  m.tube(rubber,0x161d20,[handset(.077,-.116),handset(.096,-.102),handset(.105,-.08),handset(.108,-.048),
    handset(.108,.064),handset(.105,.089),handset(.093,.109),handset(.077,.12)],.018,10)
  for(const k of sides) {
    m.housing(trim,0x34393a,handset(.079,k*.126),[.049,.064,.068],.012,'x')
    for(let j=0;j<4;j++){
      const p=handset(.105,k*.126+(j-1.5)*.008)
      m.box(rubber,0x14191b,p,[.002,.003,.043])
    }
    for(const j of sides)m.rod(alloy,0x959a94,[left+d*.061,b+1.02+k*.151,intercomZ+j*.081],[left+d*.068,b+1.02+k*.151,intercomZ+j*.081],.005,6)
  }
  m.housing(trim,0x17232a,[left+d*.069,b+1.12,intercomZ-.047],[.014,.058,.071],.003,'x')
  m.box(light,0x62a991,[left+d*.077,b+1.125,intercomZ-.047],[.003,.017,.048])
  for(let j=0;j<4;j++)for(const k of sides)m.housing(control,j===3&&k===1?0xa44231:0x45494c,
    [left+d*.069,b+1.054-j*.037,intercomZ-.047+k*.018],[.012,.023,.026],.003,'x',2)
  for(let j=0;j<6;j++)m.box(rubber,0x232721,[left+d*.067,b+.884+j*.006,intercomZ-.045],[.006,.003,.063])
  m.sticker(board,placard.driver,sideAt(left+d*.029),intercomZ-.009,b+1.329,-d*.211,.086)
  m.ring(trim,0x5d5f5c,sideAt(left+d*.029),intercomZ-.009,b+1.329,.218,.092,.002,.002)
  // Breaker panel mounted above the handset. Each legend belongs to the
  // physical toggle directly above it, with the bank mirrored in the Oedo cab.
  m.housing(desk,0xb3af9c,[left,b+1.596,intercomZ],[.051,.257,.37],.014,'x')
  m.housing(trim,0x757671,[left+d*.025,b+1.596,intercomZ],[.012,.216,.309],.009,'x')
  m.sticker(board,placard.breakers,sideAt(left+d*.032),intercomZ,b+1.596,-d*.286,.194)
  for(let j=0;j<6;j++){
    const u=intercomZ+d*(2.5-j)*.0445,v=b+1.651
    m.housing(rubber,0x15181a,[left+d*.035,v,u],[.013,.042,.035],.003,'x',2)
    m.rod(trim,0x80827e,[left+d*.041,v,u],[left+d*.048,v,u],.0103,7)
    m.rod(control,j===1||j===4?0xa02c25:0x303732,
      [left+d*.046,v,u],[left+d*.068,v+(j===4?-.016:.016),u],.007,8,.009)
  }
  m.box(desk,0x8b8a7b,[left,b+1.794,intercomZ],[.041,.153,.121])
  for(const k of sides)m.rod(chrome,0x888880,[left+d*.02,b+1.694,intercomZ+k*.166],
    [left+d*.03,b+1.694,intercomZ+k*.166],.006,7)
  for(const k of sides)for(const h of [.707,1.431])m.rod(alloy,0x92958f,[left+d*.026,b+h,intercomZ+k*.15],[left+d*.031,b+h,intercomZ+k*.15],.007,8)
  const cable:V[]=[]
  for(let i=0;i<54;i++){
    const t=i/53
    cable.push([left+d*(.076+.007*Math.cos(t*98)),b+.904-.19*Math.sin(Math.PI*t)+.007*Math.sin(t*98),intercomZ+.044-t*.091])
  }
  m.tube(rubber,0x111819,cable,.005,4)
  // Ceiling header and a sliding sun-screen cassette above the windscreen.
  const y=g.ceiling-.125
  m.box(desk,ivory,[0,y,z+.622],[g.half*1.691,.228,.194])
  m.rod(trim,0x393f40,[x-.529,y-.14,z+.684],[x+.529,y-.14,z+.684],.026,9)
  m.box(desk,0x393e3f,[x,y-.164,z+.647],[1.047,.057,.027])
  for(const k of sides){
    const u=x+k*.418
    m.housing(trim,0x5c5e59,[u,y-.151,z+.673],[.041,.089,.027],.006)
    m.rod(chrome,0xb2b29b,[u,y-.163,z+.686],[u,y-.163,z+.694],.0065,8)
    m.rod(trim,0x51555a,[u,y-.187,z+.669],[u,y-.218,z+.668],.006,7)
  }
  m.rod(rubber,0x2c3336,[x-.452,y-.218,z+.669],[x+.452,y-.218,z+.669],.009,9)
}
