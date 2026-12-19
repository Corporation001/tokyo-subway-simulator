import test from 'node:test'
import assert from 'node:assert/strict'
import {DataTexture,HalfFloatType,MeshStandardMaterial,RGBAFormat,Scene,Vector3,WebGLCubeRenderTarget} from 'three'
import {Daylight,daylight} from '../src/scene/daylight.ts'
import {Skyline} from '../src/scene/cityscape.ts'

const panorama=()=>new DataTexture(new Uint16Array(512*256*4),512,256,RGBAFormat,HalfFloatType)
const station=new WebGLCubeRenderTarget(256,{type:HalfFloatType})
station.texture.mipmaps=[256,128,64,32,16,8,4,2,1].map(width=>({width,height:width}))

test('directional light and panorama bearings agree in world space',()=>{
  for(const preset of Object.values(daylight)){
    const d=preset.direction
    assert.ok(Math.abs(d.length()-1)<1e-9)
    assert.ok(d.y>0)
    const mapRay=d.clone().applyAxisAngle(new Vector3(0,1,0),-preset.yaw)
    assert.ok(Math.abs(Math.atan2(mapRay.z,mapRay.x)*180/Math.PI-preset.mapLongitude)<1e-8)
    assert.ok(Math.abs(Math.asin(mapRay.y)*180/Math.PI-preset.altitude)<1e-8)
  }
})

test('an underground-only scene never needs an outdoor capture',()=>{
  const light=new Daylight()
  light.prepare('night',undefined,()=>assert.fail('unexpected outdoor probe'),station)
  assert.equal(light.update('night',undefined,0),undefined)
  assert.equal(light.visible,false)
  light.dispose()
})

test('twilight and moonlight share filtered radiance, keep their own bearings and release both sources',()=>{
  let total=0,retired=0,scratchFreed=0
  const pmrem=()=>({dispose(){scratchFreed++},fromEquirectangular(source,target){
    assert.ok(source.image.data)
    assert.equal(target.width,station.width)
    assert.equal(target.texture.type,station.texture.type)
    assert.deepEqual(target.texture.mipmaps,station.texture.mipmaps)
    assert.equal(target.texture.isPMREMTexture,true)
    total++
    target.addEventListener('dispose',()=>retired++)
    return target
  }})
  const world=new Scene(),light=new Daylight(),dark=panorama(),day=panorama()
  light.attach(world)
  light.prepare('day',day,pmrem,station)
  assert.equal(scratchFreed,1)
  const daylightMap=light.update('day',day,1)
  assert.equal(light.visible,true)
  assert.equal(light.uniforms.panorama.value,day)
  assert.equal(light.uniforms.radiance.value,daylightMap.texture)
  assert.equal(light.uniforms.keyDirection.value.distanceTo(daylight.day.direction),0)

  const pixels=dark.image.data
  light.prepare('dusk',dark,pmrem,station)
  const sunset=light.update('dusk',dark,1)
  const disc=pixels.slice()
  assert.ok(disc.some(x=>x>0))
  assert.notEqual(sunset,daylightMap)
  assert.equal(light.uniforms.keyDirection.value.distanceTo(daylight.dusk.direction),0)
  light.prepare('night',dark,pmrem,station)
  const moon=light.update('night',dark,1)
  assert.equal(moon,sunset)
  assert.deepEqual(pixels,disc)
  assert.equal(total,2)
  assert.equal(light.uniforms.keyDirection.value.distanceTo(daylight.night.direction),0)
  for(let n=0;n<40;n++){
    const mode=n%2?'dusk':'night'
    light.prepare(mode,dark,pmrem,station)
    assert.equal(light.update(mode,dark,n%3?1:0),moon)
    assert.equal(light.visible,!!(n%3))
  }
  assert.equal(total,2)
  assert.equal(scratchFreed,2)
  assert.equal(retired,0)
  light.dispose()
  assert.equal(world.children.length,0)
  assert.equal(light.uniforms.panorama.value,null)
  assert.equal(light.uniforms.radiance.value,null)
  assert.equal(retired,2)
  light.prepare('day',panorama(),pmrem,station)
  assert.equal(total,2)
  light.dispose()
  assert.equal(retired,2)
})

test('a failed filter can be retried without baking the disc twice',()=>{
  const light=new Daylight(),map=panorama(),pixels=map.image.data
  let released=0,scratchFreed=0
  const dispose=()=>scratchFreed++
  assert.throws(()=>light.prepare('night',map,()=>({dispose,fromEquirectangular(_,target){
    target.addEventListener('dispose',()=>released++)
    throw Error('filter rejected')
  }}),station),/filter rejected/)
  assert.equal(released,1)
  assert.equal(scratchFreed,1)
  const first=pixels.slice()
  assert.ok(first.some(x=>x>0))
  light.prepare('dusk',map,()=>({dispose,fromEquirectangular(_,target){return target}}),station)
  assert.equal(scratchFreed,2)
  assert.deepEqual(pixels,first)
  light.dispose()
})

test('the first cutting staggers existing uploads without a night sheet during the day',()=>{
  const kit=new Map()
  const stone=new MeshStandardMaterial({map:new DataTexture(),normalMap:new DataTexture(),roughnessMap:new DataTexture()})
  const night=new MeshStandardMaterial({emissiveMap:new DataTexture()})
  kit.set('stone',stone)
  kit.set('facade0night',night)
  const textures={facades:new DataTexture(),has:k=>kit.has(k),material:k=>kit.get(k)}
  const uploaded=[],renderer={initTexture:tex=>uploaded.push(tex)}
  const city=new Skyline(new Scene(),textures,{tunnel:d=>d<1000})
  const step=(d,light='day')=>city.primeApproach(d,light,renderer)
  for(let i=0;i<=400;i+=5)step(i)
  assert.equal(uploaded.length,0)
  step(420);step(420);step(421)
  assert.deepEqual(uploaded,[stone.map])
  step(425);step(540)
  assert.deepEqual(uploaded,[stone.map,stone.normalMap])
  step(550);step(555);step(565)
  assert.deepEqual(uploaded,[stone.map,stone.normalMap,textures.facades])
  step(570,'night');step(590,'dusk')
  assert.deepEqual(uploaded,[stone.map,stone.normalMap,textures.facades,night.emissiveMap])
  kit.delete('stone')
  const withoutBallast=new Skyline(new Scene(),textures,{tunnel:d=>d<1000})
  withoutBallast.primeApproach(600,'day',renderer)
  withoutBallast.primeApproach(605,'night',renderer)
  assert.deepEqual(uploaded.slice(4),[textures.facades,night.emissiveMap])
  const underground=new Skyline(new Scene(),textures,{tunnel:()=>true})
  for(let d=0;d<2000;d+=5)underground.primeApproach(d,'dusk',renderer)
  const open=new Skyline(new Scene(),textures,{tunnel:()=>false})
  open.primeApproach(0,'night',renderer)
  assert.equal(uploaded.length,6)
  stone.dispose();night.dispose()
})
