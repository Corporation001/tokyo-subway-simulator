import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {networkFrom,branches} from '../src/lines.ts'
import {Course} from '../src/course.ts'
import {departures,stationRun} from '../src/services.ts'
import {setLanguage} from '../src/i18n.ts'
import {readTrip,tripURL} from '../src/trip-links.ts'
import {tripShare} from '../src/share.ts'
import {Simulation} from '../src/simulation.ts'
import {RecordBook} from '../src/records.ts'
import {outboundPlan,platformCalls,PlatformTraffic,turnbackDoor} from '../src/platform.ts'
import {interchanges} from '../src/interchanges.ts'
import {blocked,cabinStep,closestDoor,doorPosition,furnitureBays,PlatformWalker} from '../src/walking.ts'

const json=name=>JSON.parse(readFileSync(new URL('../public/data/'+name+'.json',import.meta.url),'utf8'))
const net=networkFrom(json('rail')),tracks=json('courses')
const base='https://game.example.invalid/?id=123&mode=drive&score=75'
function station(code,i,dir=1,alight=false,id){
  const c=new Course(net[code],dir,tracks)
  const st=c.stations[c.travelIndex(i)]
  const plan=stationRun(c.line,i,dir,id)
  return {c,st,plan,traffic:new PlatformTraffic(c,st,plan,alight)}
}

test('1,384 platform links retain each directional service, language and exact station occurrence',()=>{
  const links=new Set()
  for(const k of branches){
    const line=net[k]
    for(const start of line.stops.keys())for(const dir of [1,-1]){
      const options=departures(line,start,dir)
      const calls=platformCalls(line,start,dir)
      if(!options.length){assert.deepEqual(calls,[]);continue}
      for(const c of calls){
        const [a,b]=c.service.stopIndices
        if(c.pass)assert.ok((start-a)*dir>0&&(b-start)*dir>0)
        else assert.equal(a,start)
      }
      for(const service of options){
        assert.ok(calls.some(call=>!call.pass&&call.service.id===service.id))
        const plan=stationRun(line,start,dir,service.id)
        for(const lang of ['ja','en']){
          setLanguage(lang)
          const link=tripURL(base,plan,'platform'),url=new URL(link)
          const result=readTrip(net,url.search)
          assert.equal(url.searchParams.get('lang'),lang)
          assert.equal(result.mode,'platform')
          assert.deepEqual(result.plan,plan)
          const share=tripShare(base,plan,'platform')
          assert.equal(share.url,link)
          assert.match(share.text,lang==='ja'?/ホームで待つ/:/Wait on the platform/)
          assert.doesNotMatch(link+share.text,/score|[?&]id=|東京メトロ|都営|Tokyo Metro|Toei|Fライナー|S-TRAIN|THライナー|エアポート快特/i)
          links.add(link)
        }
      }
    }
  }
  assert.equal(links.size,1384)
  assert.equal(readTrip(net,'?mode=platform&from=-1&line=TK').mode,'map')
  assert.equal(readTrip(net,'?mode=ride&mode=platform').mode,'map')
  assert.equal(readTrip(net,'?line=FK&from=14&dir=1&service=rapid&mode=platform').plan.service,undefined)
})

test('an open stationary train can be left in either mode, a partially open doorway cannot',()=>{
  const {c,plan}=station('G',8)
  for(const mode of ['ride','drive']){
    const sim=new Simulation(c,plan,mode)
    assert.ok(sim.canAlight)
    sim.useDoor();assert.equal(sim.canAlight,false)
    sim.step(2.4)
    assert.ok(sim.doors>0&&sim.doors<1)
    assert.equal(sim.canAlight,false)
    sim.step(2)
    assert.equal(sim.canAlight,false)
  }
  const end=c.stations.at(-1)
  const turn=outboundPlan(plan,end)
  assert.equal(turn.dir,-1);assert.equal(turn.start,end.i)
  assert.doesNotThrow(()=>new Simulation(new Course(c.line,-1,tracks),turn,'ride'))
})

test('turnbacks at Tochomae and Nakano-sakaue preserve longitudinal doorway positions',()=>{
  for(const [k,i,dir] of [['E',1,-1],['Mb',2,1],['S',1,-1]]){
    const {c,plan}=station(k,i,dir)
    const sim=new Simulation(c,plan,'ride'),spec=c.line.train
    for(let car=0;car<spec.count;car++)for(const door of spec.doors.keys()){
      const reverse=turnbackDoor(sim,{car,door})
      assert.ok(Math.abs(doorPosition(spec,car,door)+doorPosition(spec,reverse.car,reverse.door))<1e-8)
    }
  }
})

test('stairs preserve both services, including an opposing express beyond the station centre',()=>{
  const {traffic}=station('S',2)
  traffic.step(-traffic.far.seconds+.6)
  const {c,st,plan}=station('S',2,-1)
  const next=new PlatformTraffic(c,st,plan,false,{near:traffic.far,far:traffic.near})
  assert.equal(next.near.current.service.id,'express')
  assert.equal(next.near.phase,'passing')
  assert.ok(next.near.position>0&&next.near.speed>15&&!next.near.doors)
  assert.equal(next.far.position,traffic.near.position)
})

test('a released train closes and locks before moving, then a following rapid stops for boarding at Toyocho',()=>{
  const {traffic}=station('T',13,1,true)
  const lane=traffic.near,events=[]
  traffic.onEvent=(name,dir)=>{if(dir===1)events.push(name)}
  assert.ok(lane.boardable)
  traffic.step(7.25);assert.equal(lane.phase,'closing')
  assert.equal(lane.boardable,false);assert.equal(lane.position,0)
  traffic.step(2.25);assert.ok(lane.doors>0&&lane.doors<1)
  traffic.step(2.5);assert.ok(lane.speed>0&&lane.position>0)
  assert.equal(lane.doors,0)
  assert.deepEqual(events,['close','lock','depart'])
  assert.ok(traffic.skip())
  assert.equal(lane.current.service.id,'rapid')
  assert.ok(lane.position<0&&lane.speed>0)
  assert.equal(lane.boardable,false)
  traffic.step(-lane.seconds+.15)
  assert.equal(lane.position,0);assert.equal(lane.speed,0);assert.equal(lane.doors,0)
  traffic.step(1.3);assert.ok(lane.doors>0&&lane.doors<1&&!lane.boardable)
  traffic.step(1.5)
  assert.ok(lane.boardable)
  assert.deepEqual(events.slice(-3),['arrival','unlock','opened'])
  assert.deepEqual(lane.plan.service.stopIndices,[13,17,22])
})

test('nonstop services cross the complete platform without a door command, even at 4×',()=>{
  for(const [k,i,id] of [['T',14,'rapid'],['T',15,'rapid'],['S',1,'express'],['S',2,'express']]){
    const {traffic}=station(k,i)
    const lane=traffic.near,events=[]
    traffic.onEvent=(name,dir)=>{if(dir===1)events.push(name)}
    assert.equal(lane.current.service.id,id)
    let horn=0,passing=0,last=lane.position
    while(lane.through){
      assert.ok(lane.speed>15)
      assert.equal(lane.boardable,false);assert.equal(lane.doors,0)
      assert.ok(lane.position>=last)
      last=lane.position
      if(lane.horn)horn++
      if(lane.phase==='passing')passing++
      traffic.step(4/60)
    }
    assert.ok(horn>5&&passing>90)
    assert.deepEqual(events,[])
    assert.equal(lane.current.service.id,'local')
    traffic.step(-lane.seconds+3)
    assert.equal(lane.doors,1)
    assert.equal(lane.boardable,true)
  }
})

test('schedule jumps are silent, deterministic and never give permission to board a passing service',()=>{
  const {traffic:a}=station('S',1,-1,true),{traffic:b}=station('S',1,-1,true)
  let events=0
  a.onEvent=()=>events++
  for(let i=0;i<35;i++){
    const dt=a.current.skipSeconds
    if(dt>0){const before=events;assert.ok(a.skip());assert.equal(events,before);b.step(dt)}
    else{a.step(1.7);for(let n=0;n<17;n++)b.step(.1)}
    for(const [x,y] of [[a.near,b.near],[a.far,b.far]]){
      assert.ok(Math.abs(x.position-y.position)<1e-6)
      assert.equal(x.serial,y.serial)
      if(x.through)assert.ok(!x.doors&&!x.boardable)
    }
  }
})

test('only completed legs count across a local, a rapid and a transfer',()=>{
  const book=new RecordBook(net),start=station('T',12)
  function ride(plan,course,mode){
    const sim=new Simulation(course,plan,mode)
    let accepted=0
    sim.events=name=>{
      if(name==='arrival'){
        accepted++;book.arrive(plan,sim.results.at(-1),sim.distanceTravelled)
      }
    }
    if(mode==='drive'){
      sim.driverAssist=true
      sim.useDoor();sim.step(4);sim.setNotch(5)
    }
    for(let i=0;!sim.results.length&&i<25000;i++)sim.step(.05)
    assert.equal(accepted,1)
    return sim.current
  }
  const st=ride(start.plan,start.c,'ride')
  assert.equal(st.i,13)
  const platform=new PlatformTraffic(start.c,st,stationRun(net.T,13,1),true)
  platform.skip()
  platform.step(-platform.current.seconds+3)
  assert.ok(platform.current.boardable)
  assert.equal(book.read().recent.length,1)
  assert.equal(ride(platform.current.plan,start.c,'drive').i,17)
  assert.deepEqual(book.read().lines.T.drive.slice(13,17),[1,1,1,1])
  const g=station('G',8)
  const transfer=interchanges(net,g.plan.line,8,1).find(p=>p.line.code==='M'&&p.dir===1)
  ride(transfer,new Course(net.M,1,tracks),'ride')
  const rows=book.read().recent.map(e=>[e.code,e.from,e.to,e.automatic])
  assert.deepEqual(rows,[['M',15,16,true],['T',13,17,false],['T',12,13,true]])
})

test('the cabin and platform share door centres on every car in both directions',()=>{
  for(const {train:t} of Object.values(net)){
    for(const track of [1,-1])for(let car=0;car<t.count;car++)for(const [door,z] of t.doors.entries()){
      const d=doorPosition(t,car,door,track)
      assert.deepEqual(closestDoor(t,d,track),{car,door,distance:0})
      const p={x:0,d:-z}
      assert.equal(cabinStep(t,car,p,0,5,0),undefined)
      assert.ok(p.x<t.width/2)
      assert.equal(cabinStep(t,car,p,0,5,-1),undefined)
      assert.deepEqual(cabinStep(t,car,p,0,-4,-1),{car,door,walk:true})
      p.x=0;p.d=-z
      assert.deepEqual(cabinStep(t,car,p,0,4,1),{car,door,walk:true})
    }
    const aisle={x:0,d:1.3}
    assert.equal(cabinStep(t,0,aisle,0,3,1),undefined)
    assert.ok(Math.abs(aisle.x)<.65)
  }
})

test('an island can be crossed, but a screen door only leads to its own open train',()=>{
  const {st,c,traffic}=station('S',1,1,true)
  const spec=c.line.train,walker=new PlatformWalker(st,spec,11,[],traffic)
  const door=doorPosition(spec,4,3)
  walker.place(door)
  assert.ok(traffic.island)
  assert.equal(walker.move(0,12),undefined)
  assert.equal(traffic.selected,-1)
  assert.equal(walker.x,walker.max)
  assert.equal(walker.boarding,undefined)
  const far=traffic.far
  traffic.step(-far.seconds)
  assert.equal(far.phase,'passing')
  assert.equal(walker.move(0,2),undefined)
  traffic.step(far.nextIn+3)
  assert.ok(far.boardable)
  assert.ok(walker.move(0,1)?.walk)
  walker.place(door,1)
  walker.move(0,4);walker.move(0,-3)
  assert.equal(traffic.selected,1)
})

test('separate platforms and stacked levels use the direction change in transfers',()=>{
  for(const [code,i,layout] of [['S',2,'side'],['H',4,'stacked'],['C',15,'stacked']]){
    const {traffic,st,c}=station(code,i,1,true)
    assert.equal(st.layout,layout)
    assert.equal(traffic.island,false)
    if(layout==='stacked')assert.equal(traffic.far,undefined)
    const walker=new PlatformWalker(st,c.line.train,10,[],traffic)
    walker.place(1,-1);walker.move(0,10*st.side)
    assert.equal(traffic.selected,1)
    assert.equal(interchanges(net,c.line,i,1)[0].dir,-1)
    assert.equal(walker.x,st.side===1?walker.max:walker.min)
    assert.equal(walker.move(0,-15*st.side),undefined)
    assert.equal(walker.x,st.side===1?walker.min:walker.max)
  }
})

test('each fitting has its own bay outside the stair approach on all 586 directional platforms',()=>{
  let count=0
  for(const line of Object.values(net))for(const dir of [1,-1]){
    const c=new Course(line,dir,tracks)
    for(const st of c.stations){
      const n=Math.floor((st.half-3)/6.2),slots=furnitureBays(n)
      const previous=Array.from({length:2*n-1},(_,i)=>i).filter(i=>i!==n-1&&i!==n)
      for(const [kind,period,offset] of [['bench',3,1],['map',4,2],['machine',5,0]]){
        const expected=previous.filter(i=>i%period===offset).length
        assert.equal(slots.filter(item=>item===kind).length,expected)
      }
      assert.ok(slots.slice(n-2,n+1).every(item=>!item))
      count++
    }
  }
  assert.equal(count,586)
})

test('long steps respect pillars, stairs, machines, signs, benches and the platform ends',()=>{
  const {st,c,traffic}=station('G',8)
  for(const kind of ['post','stairs','machine','map','bench']){
    const fixture={kind,x:4.29,d:0,width:.48,depth:1.5,round:false}
    const w=new PlatformWalker(st,c.line.train,11,[fixture],traffic)
    w.place(0)
    w.move(0,15)
    assert.ok(w.x<fixture.x&&!blocked(w.x,w.d,fixture))
    if(kind==='bench'){
      const standing=w.x
      assert.ok(w.sit());assert.equal(w.x,fixture.x)
      w.move(10,10);assert.equal(w.d,fixture.d)
      assert.ok(w.sit());assert.equal(w.x,standing)
      // Even a future custom station must reject an obstructed seat.
      w.fixtures.push({kind:'map',x:fixture.x+.02,d:fixture.d,width:.085,depth:2.09})
      assert.equal(w.sit(),false)
      assert.equal(w.seat,undefined)
      w.fixtures.pop()
    }
    w.move(200,0);assert.ok(w.d<st.half)
    w.move(-500,0);assert.ok(w.d> -st.half)
  }
})
