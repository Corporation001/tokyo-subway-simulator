import test from 'node:test'
import assert from 'node:assert/strict'
import {defaults,readPreferences} from '../src/ui.ts'
import {driveKeys,notchStep,notchAt,notchPosition} from '../src/mascon.ts'

test('first visits start with a pull-to-power slider, existing drivers keep their buttons and keys',()=>{
  assert.equal(defaults.mascon,'slider')
  assert.equal(defaults.powerKey,'down')
  const existing={quality:'low',volume:.42,muted:true,assist:true,light:'night',shake:false}
  assert.deepEqual(readPreferences(JSON.stringify(existing)),{...existing,mascon:'buttons',powerKey:'up'})
  for(const mascon of ['buttons','slider'])for(const powerKey of ['up','down']){
    const prefs={...existing,mascon,powerKey}
    assert.deepEqual(readPreferences(JSON.stringify(prefs)),prefs)
  }
  for(const invalid of [null,'null','bad','[]','{}','{"mascon":"??","powerKey":"near"}']){
    assert.deepEqual(readPreferences(invalid),defaults)
  }
})

test('drive cues and both keyboard pairs agree for the pull and classic settings',()=>{
  for(const [powerKey,power,brake,up,down] of [
    ['down','↓ / S','↑ / W',-1,1],
    ['up','↑ / W','↓ / S',1,-1]
  ]){
    assert.equal(driveKeys[powerKey].power.label,power)
    assert.equal(driveKeys[powerKey].brake.label,brake)
    for(const key of ['ArrowUp','KeyW'])assert.equal(notchStep(key,powerKey),up)
    for(const key of ['ArrowDown','KeyS'])assert.equal(notchStep(key,powerKey),down)
    for(const key of ['KeyC','KeyA','KeyB','KeyN','Space'])assert.equal(notchStep(key,powerKey),0)
  }
})

test('the vertical gate has 15 detents, clamps drags and resists jitter on a boundary',()=>{
  // A 280 px track has one mark every 20 px. N sits nine marks below EB.
  const marks=Array.from({length:15},(_,i)=>notchAt(i*20,280))
  assert.deepEqual(marks,[-9,-8,-7,-6,-5,-4,-3,-2,-1,0,1,2,3,4,5])
  assert.equal(notchPosition(-9),0)
  assert.equal(notchPosition(0)*280,180)
  assert.equal(notchPosition(5),1)
  assert.equal(notchAt(-45,280),-9)
  assert.equal(notchAt(440,280),5)
  assert.equal(notchAt(191,280,0),0)
  assert.equal(notchAt(195,280,0),1)
  assert.equal(notchAt(189,280,1),1)
  assert.equal(notchAt(184,280,1),0)
  assert.equal(notchAt(191,280),1)
})
