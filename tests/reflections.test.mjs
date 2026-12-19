import assert from 'node:assert/strict'
import {test} from 'node:test'
import {CustomBlending,MeshBasicMaterial,MeshStandardMaterial,NormalBlending,ShaderLib} from 'three'
import {Batch} from '../src/scene/geometry.ts'
import {coveredColour,Reflections} from '../src/scene/reflections.ts'

const source=()=>({...ShaderLib.standard,uniforms:{}})
test('MSAA uses a covered location for paint on narrow geometry without disturbing normal gradients',()=>{
  const s=source()
  coveredColour(s)
  for(const stage of [s.vertexShader,s.fragmentShader]){
    assert.match(stage,/centroid varying vec4 vColor/)
    assert.doesNotMatch(stage,/centroid varying vec3 vNormal/)
  }
})

test('the line filter follows actual buffer size and disengages when MSAA returns',()=>{
  const detail=new Reflections()
  const lamp=new MeshBasicMaterial()
  detail.signalLens(lamp)
  detail.resize(1280,720)
  assert.equal(lamp.customProgramCacheKey(),'signal-lens')
  const m=new MeshStandardMaterial()
  detail.install(m,true,'chrome')
  const low=m.customProgramCacheKey()
  const shader=source()
  m.onBeforeCompile(shader)
  assert.equal(m.blending,CustomBlending)
  assert.equal(shader.uniforms.railLight.value,detail.rail)
  assert.equal(shader.uniforms.gatePlane.value,detail.opening)
  assert.deepEqual(shader.uniforms.lineViewport.value.toArray(),[1280,720])
  const version=m.version
  detail.resize(390,844)
  assert.equal(m.version,version)
  assert.deepEqual(shader.uniforms.lineViewport.value.toArray(),[390,844])
  detail.resize(2240,0)
  assert.ok(m.version>version)
  assert.notEqual(lamp.customProgramCacheKey(),'signal-lens')
  assert.equal(m.blending,NormalBlending)
  assert.notEqual(m.customProgramCacheKey(),low)
  const high=source()
  m.onBeforeCompile(high)
  assert.ok(!high.uniforms.lineViewport&&high.uniforms.railLight&&high.uniforms.gatePlane)
  detail.resize(844,390)
  assert.equal(m.customProgramCacheKey(),low)
  detail.dispose()
  lamp.dispose()
  m.dispose()
})

test('wire coverage stays on the original centreline and off neighbouring beams',()=>{
  const m=new MeshStandardMaterial()
  const b=new Batch({frame:d=>({x:d,y:1,z:0,dx:1,dz:0})},{material:()=>m})
  b.sweep('steel',10,14,[[-.035,4.55],[.035,4.55]],0xffffff,1,2,undefined,undefined,'wire')
  b.sweep('steel',10,14,[[-.12,4.71],[.12,4.71]],0xffffff,1,2)
  b.finish()
  assert.equal(b.group.children.length,1)
  const mesh=b.group.children[0]
  const {lineSection:line,position}=mesh.geometry.attributes
  assert.equal(line.count,position.count)
  for(let i=0;i<line.count;i++){
    assert.equal(line.getY(i),1)
    if(i<6){
      assert.ok(Math.abs(line.getZ(i)-.035)<1e-6)
      assert.equal(line.getW(i)*line.getZ(i),position.getZ(i))
    }else assert.equal(line.getZ(i),0)
  }
  b.dispose()
  m.dispose()
})

test('island and side platforms keep a local metric basis under both directions',()=>{
  for(const sign of [-1,1]){
    const m=new MeshStandardMaterial()
    const b=new Batch({frame:d=>({x:3,y:1,z:-d,dx:0,dz:-1})},{material:()=>m})
    b.sweep('granite',88,112,[[sign*2,1],[sign*3,1]],0xffffff,2.12,1.5,undefined,undefined,
      {edge:sign*2,inward:sign,centre:100,width:sign===1?7.5:0,height:3.7})
    b.finish()
    const mesh=b.group.children[0]
    const {canopy,platform,position}=mesh.geometry.attributes
    for(let i=0;i<position.count;i++){
      assert.equal(canopy.getX(i),sign)
      assert.ok(platform.getX(i)===i%2) // Both signs of zero denote the platform edge.
      assert.ok(Math.abs(platform.getY(i)+position.getZ(i)+100)<.0001)
      assert.equal(canopy.getZ(i),sign===1?7.5:0)
    }
    b.dispose()
    m.dispose()
  }
})
