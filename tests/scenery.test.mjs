import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {networkFrom} from '../src/lines.ts'
import {Course} from '../src/course.ts'
import {Simulation} from '../src/simulation.ts'
import {mix,smoothstep} from '../src/lines.ts'
import {exterior} from '../src/scene/exterior.ts'
import {Clearance} from '../src/scene/clearance.ts'
import {spans,onTruss} from '../src/scene/bridges.ts'
import {Batch} from '../src/scene/geometry.ts'
import {Station} from '../src/scene/station.ts'
import {BoxGeometry,Matrix4,MeshBasicMaterial} from 'three'
const data=n=>readFileSync(new URL('../public/data/'+n,import.meta.url))
const T=networkFrom(JSON.parse(data('rail.json'))).T
const paths=JSON.parse(data('courses.json'))
const {roads,banks,buildings}=JSON.parse(gunzipSync(data('riverside.bin')))
test('platform doors return to the same endpoints after partial reversals at distant world coordinates',()=>{
  const shape=new BoxGeometry(),mat=new MeshBasicMaterial()
  const leaf=new Batch(null,{material:()=>mat})
  leaf.add(shape,'door',new Matrix4().makeRotationY(.73).setPosition(14312,1.8,-9036),0xffffff)
  leaf.finish()
  const matrix=leaf.group.children[0].instanceMatrix.array
  const base=matrix.slice()
  const station={slideA:leaf,slideB:{slide(){}},steps:{slide(){}},t:{doorWidth:1.3},last:0}
  const update=open=>Station.prototype.update.call(station,open)
  update(1)
  const open=matrix.slice()
  assert.ok(Math.abs(Math.hypot(open[12]-base[12],open[14]-base[14])-.93)<.001)
  for(let n=0;n<12;n++){
    for(let j=1;j<=180;j++)update(1-.78*j/180)
    for(let j=1;j<=126;j++)update(.22+.78*j/126)
    assert.deepEqual(matrix,open)
    update(.000006);update(0)
    assert.equal(station.last,0)
    assert.deepEqual(matrix,base)
    update(.999994);update(1)
    assert.equal(station.last,1)
    assert.deepEqual(matrix,open)
  }
  leaf.dispose();mat.dispose();shape.dispose()
})
function wet(x,z){
  return banks.some(ring=>{
    let hit=false
    for(let j=0;j<ring.length;j++){
      const [a,b]=ring[j],[c,d]=ring[(j+1)%ring.length]
      if((z>b)!==(z>d)&&x<(c-a)*(z-b)/(d-b)+a)hit=!hit
    }
    return hit
  })
}
test('exterior lens clearance changes continuously across the Tozai portal and both stations',t=>{
  for(const dir of [1,-1]){
    const c=new Course(T,dir,paths)
    const sim=new Simulation(c,{line:T,start:dir===1?14:15,dir},'ride')
    const poses=[[0,0],[-.85,-.92],[1.1,-.97]]
    const last=poses.map(()=>null)
    let worst=0,heightStep=0
    while(!sim.results.length&&sim.elapsed<210){
      sim.step(1/60)
      const face=sim.stopped?sim.current.side:mix(sim.current.side,sim.target.side,smoothstep(.24,.76,sim.progress))
      poses.forEach(([pan,tilt],i)=>{
        const p=exterior(c,sim.position+c.halfTrain,face,pan,tilt,0)
        if(last[i]){
          worst=Math.max(worst,Math.abs(p.x-last[i].x))
          heightStep=Math.max(heightStep,Math.abs(p.height-last[i].height))
        }
        last[i]=p
      })
    }
    assert.ok(sim.results.length)
    t.diagnostic('dir '+dir+', maximum per frame in metres '+JSON.stringify({lateral:worst,height:heightStep}))
    assert.ok(worst<.1&&heightStep<.1)
  }
})
test('the surface building above Minami-sunamachi stops above both train clearances',()=>{
  const rect=JSON.parse(gunzipSync(data('buildings.bin'))).find(([x,z])=>x===7398&&z===1294)
  assert.ok(rect)
  const [x,z,w,l,angle]=rect
  for(const dir of [-1,1]){
    const course=new Course(T,dir,paths),mask=new Clearance(course)
    const track=course.frame(course.stations[course.travelIndex(14)].d)
    const base=mask.floor(x,z,w,l,angle/1000)
    assert.ok(base>track.y+5.5&&base<0)
    assert.equal(mask.floor(x+70000,z,w,l,angle/1000),-Infinity)
  }
})
test('two directions cross the same mapped Arakawa and Nakagawa banks',()=>{
  for(const dir of [-1,1]){
    const course=new Course(T,dir,paths)
    const trusses=spans(course).filter(s=>s.truss)
    assert.equal(trusses.length,1)
    const [{a,b}]=trusses
    assert.equal(b-a,1236)
    const crossings=course.track.water.filter(([s])=>onTruss(course,s))
    assert.equal(crossings.length,2)
    for(const [u,v] of crossings){
      for(const [at,underwater] of [[u-10,false],[u+11,true],[v-11,true],[v+10,false]]){
        const p=course.frame(at)
        assert.equal(wet(p.x,p.z),underwater,dir+' at '+at)
      }
    }
  }
})
test('supplementary buildings have unique centres outside the river',()=>{
  const old=new Set(['sky.bin','buildings.bin'].flatMap(k=>JSON.parse(gunzipSync(data(k))).map(([x,y])=>x+','+y)))
  assert.ok(roads.some(([name])=>name==='清砂大橋通り'))
  assert.ok(roads.some(([name])=>name.includes('中央環状')))
  for(const [x,y,w,l,angle,h] of buildings){
    const key=x+','+y
    assert.ok(!old.has(key),key)
    old.add(key)
    assert.ok(w>=4&&l>=4&&h>=0&&Number.isFinite(angle))
    assert.equal(wet(x,y),false,key)
  }
})
