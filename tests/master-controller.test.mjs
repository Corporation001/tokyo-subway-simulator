import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Group,PerspectiveCamera,Vector2,Vector3} from 'three'
import {runnerImport} from 'vite'
import {getTrainSpec} from '../src/train/fleet.ts'
import {notchScale,placard} from '../src/train/printing.ts'
import {cabNotchAt} from '../src/mascon.ts'

test('the cab grip pulls towards the driver and the index tracks every printed notch',async()=>{
  // Use the actual cab builder, including its signed texture height on the desk.
  const {module:{cabPosition,driverCab,masterHandle,setMasterPosition}}=await runnerImport('./src/train/cab.ts')
  const {module:{CoachMesh}}=await runnerImport('./src/train/geometry.ts')
  assert.deepEqual(notchScale,['EB','B8','B7','B6','B5','B4','B3','B2','B1','N','P1','P2','P3','P4','P5'])
  const model=new CoachMesh()
  masterHandle(model)
  const lever=model.build({},'controller')
  const body=lever.children[0].geometry,vertices=body.getAttribute('position')
  // The tip is the leftmost vertex on the sliding shoe, below the grip.
  const tip=new Vector3()
  for(let i=0;i<vertices.count;i++){
    if(vertices.getY(i)<.02&&vertices.getX(i)<tip.x)tip.fromBufferAttribute(vertices,i)
  }
  for(const code of ['G','E']){ // Left and right driving positions.
    const f=getTrainSpec(code),eye=cabPosition(f),cab=new CoachMesh()
    let marks
    cab.sticker=(_finish,rect,at,x,z,_width,height)=>{
      if(rect.every((v,i)=>v===placard.notch[i])){
        marks=notchScale.map((_,i)=>at(x,z+height*(.5-(i+.5)/notchScale.length)))
      }
    }
    driverCab(cab,f,{half:f.width/2,ceiling:f.height-.1})
    assert.ok(marks,code+' missing controller scale')
    let lastZ=-Infinity,lastDip=-Infinity
    for(let n=-9;n<=5;n++){
      setMasterPosition(lever,f,n)
      const grip=lever.localToWorld(new Vector3(0,body.boundingBox.max.y,0))
      const dip=Math.atan2(eye.y-grip.y,eye.z-grip.z)
      const pointer=lever.localToWorld(tip.clone()),[,y,z]=marks[n+9]
      const atScale=eye.z+(pointer.z-eye.z)*(y-eye.y)/(pointer.y-eye.y)
      assert.ok(Math.abs(atScale-z)<.0015,code+' visible pointer '+n)
      assert.equal(Math.sign(grip.z-lever.position.z),Math.sign(n),code+' tilt '+n)
      assert.ok(grip.z>lastZ&&dip>lastDip,code+' direction from the driver at '+n)
      lastZ=grip.z
      lastDip=dip
    }
  }
})

test('a grab follows the visible handle through all detents with camera tilt and zoom',async()=>{
  const {module:{cabPosition,gripStops,masterHandle,setMasterPosition}}=await runnerImport('./src/train/cab.ts')
  const {module:{CoachMesh}}=await runnerImport('./src/train/geometry.ts')
  const model=new CoachMesh()
  masterHandle(model)
  const lever=model.build({},'controller')
  const car=new Group()
  car.position.set(120,8,-583)
  car.rotation.set(.02,1.2,.03)
  car.add(lever)
  for(const code of ['G','E']){
    const f=getTrainSpec(code)
    for(const [fov,tilt,aspect] of [[68,-.127,1366/812],[39,-.659,1.7],[82,-.21,390/844]]){
      const camera=new PerspectiveCamera(fov,aspect,.035,2410)
      camera.position.copy(cabPosition(f))
      camera.rotateX(tilt)
      car.add(camera)
      for(const n of [-9,-4,0,2,5]){
        setMasterPosition(lever,f,n)
        car.updateMatrixWorld()
        const p=lever.localToWorld(new Vector3(.03,.124,0)).project(camera)
        const ys=gripStops(lever,f,camera,new Vector2(p.x,p.y))
        assert.equal(ys.length,15)
        assert.ok(Math.abs(ys[n+9]-p.y)<1e-6)
        const positions=ys.map(y=>406*(1-y))
        for(const [index,y] of positions.entries())assert.equal(cabNotchAt(y,positions,n),index-9)
        assert.equal(gripStops(lever,f,camera,new Vector2(-.95,.92)),undefined)
      }
      car.remove(camera)
    }
  }
})
