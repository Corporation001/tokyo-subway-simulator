import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {networkFrom,branches,lines,pointAt,position} from '../src/lines.ts'
import {Course} from '../src/course.ts'
import {Simulation} from '../src/simulation.ts'
const json=file=>JSON.parse(readFileSync(new URL('../public/data/'+file+'.json',import.meta.url),'utf8'))
const network=networkFrom(json('rail'))
const tracks=json('courses')
const course=(code='G',dir=1)=>new Course(network[code],dir,tracks)
test('13 lines, Honancho branch, double Oedo visit and Y/F overlap',()=>{
  assert.equal(lines.length,13);assert.equal(Object.keys(network).length,14)
  assert.equal(Object.values(network).flatMap(l=>l.stops).length,293)
  assert.equal(Object.values(network).reduce((x,l)=>x+l.length,0),312300)
  assert.equal(network.E.stops[0].name,network.E.stops[28].name)
  assert.deepEqual(network.F.stops.slice(0,6).map(x=>x.name),network.Y.stops.slice(0,6).map(x=>x.name))
  assert.equal(network.Mb.stops.at(-1).code,'M06')
  for(const line of Object.values(network)) for(const s of line.stops){
    const p=pointAt(line.path,s.d)
    assert.ok(Math.hypot(p.x-s.x,p.y-s.y)<.1,line.code+' '+s.name)
  }
})
for(const code of branches)for(const dir of [1,-1]){
  test(code+' '+dir+' end-to-end physical track and automatic stops',()=>{
    const c=course(code,dir)
    assert.equal(c.stations.length,c.line.stops.length)
    assert.ok(Math.abs(c.length-c.line.length)<450,code)
    for(let i=0;i<c.stations.length;i++){
      const s=c.stations[i],p=c.frame(s.d)
      assert.ok(Math.abs(c.chainage(s.d)-s.stop.d)<.01)
      assert.ok(Math.hypot(p.x-s.stop.x,p.z-s.stop.y)<300,s.stop.name)
      assert.ok(i===0 || s.d>c.stations[i-1].d+250)
      assert.equal(s.i,dir===1?i:c.stations.length-1-i)
    }
    const sim=new Simulation(c,{line:network[code],dir,start:c.stations[0].i},'ride')
    const events=[]
    sim.events=n=>events.push(n)
    while(sim.elapsed<7000&&sim.phase!=='end'){
      sim.step(.2)
      assert.equal(sim.doors*sim.speed,0)
      assert.ok(sim.velocity>=0&&sim.velocity<=c.line.max+.1)
    }
    assert.equal(sim.phase,'end',sim.current.stop.name+' rem '+sim.remaining+' speed '+sim.speed)
    assert.equal(sim.results.length,c.stations.length-1)
    assert.ok(sim.results.every(r=>!r.corrected&&Math.abs(r.error)<.14))
    for(const n of ['depart','lock','unlock','arrival','close','approach'])assert.equal(events.filter(e=>e===n).length,c.stations.length-1)
  })
}
test('manual door interlock, traction and emergency brake, auto recovery',()=>{
  const c=course(),s=new Simulation(c,{line:c.line,start:8,dir:1},'drive')
  s.setNotch(5);s.step(1);assert.equal(s.speed,0)
  s.useDoor();s.step(3.8);s.setNotch(5);s.step(15);assert.ok(s.velocity>35)
  s.useDoor();assert.equal(s.doors,0)
  s.setNotch(-9);s.step(18);assert.equal(s.velocity,0)
  s.setNotch(5);s.step(64);assert.equal(s.phase,'missed')
  s.recover();assert.equal(s.phase,'stopped');s.useDoor();s.step(3)
  assert.equal(s.current.i,9);assert.equal(s.doors,1);assert.equal(s.score,0)
})
test('the interlock rejects invalid input and holding emergency engages it just once',()=>{
  const c=course(),s=new Simulation(c,{line:c.line,start:8,dir:1},'drive')
  const events=[]
  s.events=name=>events.push(name)
  assert.equal(s.setNotch(5),false)
  s.useDoor();s.step(2)
  assert.equal(s.setNotch(1),false)
  s.step(2)
  assert.equal(s.setNotch(NaN),false)
  assert.equal(s.setNotch(-9),true)
  assert.equal(s.setNotch(-10),false)
  assert.equal(s.notch,-9)
  assert.equal(events.filter(e=>e==='brake').length,1)
  assert.equal(s.setNotch(0),true)
  assert.equal(s.setNotch(5),true)
  assert.equal(s.phase,'driving')
  assert.equal(s.setNotch(6),false)
  assert.equal(s.notch,5)
  s.switchMode()
  assert.equal(s.setNotch(-9),false)
  assert.equal(s.notch,0)
})
test('reverse boarding, interpolation and express calls',()=>{
  const c=course('S',-1)
  const train={from:18,to:17,progress:.46,segmentSeconds:90,destinationIndex:13,dir:-1,stopIndices:[18,16,13]}
  const p=position(train,c.line,15)
  assert.ok(c.line.stops[17].d<p&&p<c.line.stops[18].d)
  const s=new Simulation(c,{line:c.line,start:18,dir:-1,train},'ride')
  assert.equal(s.phase,'driving');assert.equal(s.target.i,16)
  s.step(900);assert.equal(s.phase,'end');assert.equal(s.current.i,13);assert.equal(s.results.length,2)
})

test('boarding an express at a pass-through platform keeps the reported position and previous call separate',()=>{
  for(const dir of [1,-1])for(const moving of [true,false]){
    const c=course('S',dir)
    const stops=dir===1?[0,3,5]:[5,3,0]
    const from=stops[0]+dir
    const train={from,to:moving?from+dir:null,progress:moving?.03:0,dir,
      type:'急行',destinationIndex:stops.at(-1),stopIndices:stops}
    const s=new Simulation(c,{line:c.line,start:from,dir,train},'ride')
    const p=c.stations[c.travelIndex(from)],next=c.stations[p.index+1]
    assert.deepEqual(s.calls.map(st=>st.i),stops)
    assert.equal(s.current.i,stops[0])
    assert.equal(s.target.i,3)
    assert.equal(s.passing.i,from)
    assert.ok(Math.abs(s.position-(p.d+train.progress*(next.d-p.d)))<.001)
    assert.equal(s.phase,'driving')
    assert.equal(s.doors,0)
    assert.equal(s.speed>0,moving)
    s.step(900)
    assert.equal(s.phase,'end')
    assert.equal(s.results.length,2)
  }
})

test('a manual reopen reverses from the current door gap, never unlocks the wrong side or permits traction',()=>{
  for(const t of [.16,1.48,1.67,2.4,3.21,3.52]){
    const c=course(),s=new Simulation(c,{line:c.line,start:8,dir:1},'drive')
    const events=[]
    s.events=event=>events.push(event)
    s.useDoor();s.step(t)
    const initial=s.doors
    s.useDoor()
    assert.equal(s.phase,'opening')
    assert.equal(s.doors,initial)
    assert.equal(s.setNotch(5),false)
    s.useDoor()
    let before=initial
    for(let i=0;i<160&&s.phase==='opening';i++){
      s.step(1/60)
      assert.ok(s.doors>=before&&s.doors-before<.02)
      assert.equal(s.left,0)
      assert.equal(s.right,s.doors)
      assert.equal(s.speed,0)
      before=s.doors
    }
    assert.deepEqual(events,['close','reopen','opened'])
    assert.equal(s.phase,'open');assert.equal(s.doors,1)
    s.useDoor();s.step(3.7)
    assert.equal(s.setNotch(1),true)
    s.step(1);s.useDoor();assert.equal(s.doors,0)
  }
})

test('carried live estimate never overrides the controller or fast forward',()=>{
  const c=course('E',1)
  const train={id:'check',line:'E',dir:1,number:'42',type:'各駅停車',basis:'live',from:0,to:null,
    progress:0,segmentSeconds:0,updatedAt:1000000,destinationIndex:38,stopIndices:[]}
  const s=new Simulation(c,{line:c.line,dir:1,start:0,train},'ride')
  s.observe(train,1000000,1001110,1)
  assert.equal(s.following,true)
  s.step(10)
  assert.equal(s.phase,'open')
  const update={...train,to:1,progress:.7,segmentSeconds:65}
  s.observe(update,1000000,1001120,1)
  assert.equal(s.position,0)
  s.step(9)
  assert.equal(s.phase,'driving')
  const p=s.position
  s.observe(train,1000000,1001125,2)
  assert.equal(s.following,false)
  s.observe(train,1000000,1140000,1)
  assert.equal(s.following,false)
  s.switchMode();s.observe(train,1000000,1001000,1)
  assert.equal(s.following,false)
  assert.equal(s.position,p)
})
test('all profiles have finite gradients and level station centres',()=>{
  for(const code of branches)for(const dir of [1,-1]){
    const c=course(code,dir)
    for(let d=0;d<c.length;d+=5){
      assert.ok(Math.abs(c.grade(d))<.035,code+' '+dir+' '+d)
    }
    for(const st of c.stations){
      assert.ok(Math.abs(c.grade(st.d))<.00001)
      assert.ok(Math.abs(c.frame(st.d).y-st.railZ)<.012)
    }
  }
  assert.equal(course('E').stations[23].platformDepth,32.8)
  assert.equal(course('E',-1).stations[15].platformDepth,42.3)
  assert.equal(course('I').stations[3].platformDepth,23.8)
  assert.equal(course('I',-1).stations[23].platformDepth,17.6)
  assert.equal(course('G').stations[9].side,1)
})
test('driver assistance can land under power without a premature departure',()=>{
  for(const code of branches)for(const dir of [1,-1]){
    const c=course(code,dir)
    const s=new Simulation(c,{line:c.line,dir,start:c.stations[0].i},'drive')
    s.driverAssist=true;s.useDoor();s.step(4)
    assert.equal(s.phase,'closed')
    s.setNotch(5)
    s.step(240)
    assert.equal(s.phase,'stopped',code+' '+dir+' '+s.remaining)
    assert.ok(!s.results[0].corrected&&Math.abs(s.lastError)<.25)
    assert.equal(s.doors,0)
  }
})

test('clearance at every station and door on both tracks',t=>{
  let min=Infinity,largest=0,pairs=0,total=0,fillers=0,poseGap=Infinity
  for(const code of branches)for(const dir of [1,-1]){
    const c=course(code,dir),spec=c.line.train
    for(const station of c.stations){
      pairs++
      for(let i=0;i<spec.count;i++){
        const centre=station.d+c.halfTrain-(i+.5)*spec.length
        for(const z of spec.doors){
          total++
          const gap=station.edge-c.bodyEdge(centre,z,station.side)
          assert.ok(gap>.038,station.stop.code+' clearance '+gap)
          min=Math.min(gap,min);largest=Math.max(largest,gap)
          if(gap>.112)fillers++
        }
        for(const z of [-spec.length/2,0,spec.length/2]){
          const gap=station.edge-c.bodyEdge(centre,z,station.side)
          assert.ok(gap>.038,station.stop.code+' body clearance '+gap)
          poseGap=Math.min(gap,poseGap)
        }
      }
    }
  }
  assert.equal(pairs,586)
  assert.ok(largest<.45)
  t.diagnostic(JSON.stringify({pairs,total,fillers,min,largest,poseGap}))
})
