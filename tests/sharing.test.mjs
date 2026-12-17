import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {branches,destIndex,home,networkFrom} from '../src/lines.ts'
import {Course} from '../src/course.ts'
import {Simulation} from '../src/simulation.ts'
import {displayCode,displayLine} from '../src/identity.ts'
import {resolveLanguage,setLanguage} from '../src/i18n.ts'
import {departures,stationRun} from '../src/services.ts'
import {freeRun,readTrip,tripURL} from '../src/trip-links.ts'
import {manualStops,stopError,tripShare} from '../src/share.ts'

const data=name=>JSON.parse(readFileSync(new URL('../public/data/'+name+'.json',import.meta.url),'utf8'))
const net=networkFrom(data('rail')),tracks=data('courses')
const base='https://example.org/sim/?photo=0&score=100&train=old#secret'
const forbidden=/都営|東京都交通局|東京メトロ|東京地下鉄|Tokyo Metro|Toei|[FＦ]ライナー|[TＴ][HＨ]ライナー|S-TRAIN|エアポート快特|ロマンスカー|[?&](?:train|score|photo|error|assist|corrected)=|secret/i
const checkIdentity=share=>{
  const output=[share.title,share.text,share.url].join('\n')
  assert.doesNotMatch(output,forbidden)
  for(const l of Object.values(net)){
    assert.ok(!output.includes(l.name)&&!output.includes(l.en),output)
  }
}
const result={name:'京橋',from:8,to:9,error:-.084,score:97,corrected:false,automatic:false,assisted:false}

test('all station visits, directions, service calls, locales and modes round-trip without leaking feed names',t=>{
  const patterns=new Set(),links=new Set(),visited=new Set()
  let local=0,fast=0
  for(const code of branches){
    const line=net[code]
    for(const start of line.stops.keys())for(const dir of [1,-1]){
      const choices=departures(line,start,dir)
      if(!line.stops[start+dir]){
        assert.deepEqual(choices,[])
        const {plan}=readTrip(net,`?line=${displayCode(code)}&from=${start}&dir=${dir}`)
        assert.equal(plan.start,start)
        assert.equal(plan.dir,-dir)
        continue
      }
      for(const option of choices){
        visited.add(code+'/'+start)
        if(option.id==='local')local++
        else{fast++;patterns.add([code,dir,option.id].join('/'))}
        const plan=stationRun(line,start,dir,option.id)
        for(const lang of ['ja','en']){
          setLanguage(lang)
          for(const mode of ['map','ride','drive']){
            const url=tripURL(base,plan,mode)
            assert.ok(!links.has(url),url)
            links.add(url)
            const u=new URL(url),out=readTrip(net,u.search)
            assert.equal(u.origin+u.pathname,'https://example.org/sim/')
            assert.equal(u.searchParams.get('line'),displayCode(code))
            assert.equal(u.searchParams.get('service'),option.id)
            assert.equal(resolveLanguage(u.search,lang==='ja'?'en':'ja',[]),lang)
            assert.equal(out.mode,mode)
            assert.deepEqual(out.plan,plan)
            assert.equal(destIndex(out.plan),option.stopIndices.at(-1))
            assert.equal(tripURL(url,out.plan,out.mode),url)
            const to=option.stopIndices[1]
            const share=tripShare(base,plan,mode,[{...result,from:start,to,name:line.stops[to].name}])
            assert.equal(share.url,url)
            assert.ok(share.title.includes(displayLine(code)[lang==='en'?'en':'name']))
            checkIdentity(share)
            if(mode!=='drive')assert.doesNotMatch(share.text,/pts|補助|誤差|スコア|assist|score/i)
          }
        }
      }
    }
  }
  assert.equal(branches.length,14)
  assert.equal(visited.size,293)
  assert.equal(local,558)
  assert.equal(fast,134)
  assert.equal(patterns.size,19)
  assert.equal(links.size,4152)
  t.diagnostic(links.size+' distinct trip URLs for '+local+' local and '+fast+' fast departures')
})

test('the two TK28 visits, Shinjuku and the shared AK06 junction remain distinct',()=>{
  setLanguage('ja')
  for(const [code,start,dir,symbol,number,next] of [
    ['E',0,1,'TK','TK28','新宿西口'],['E',28,1,'TK','TK28','西新宿五丁目'],
    ['E',27,1,'TK','TK27','都庁前'],['Mb',3,-1,'HN','AK06','中野新橋'],['M',5,-1,'AK','AK06','新中野']
  ]){
    const plan=stationRun(net[code],start,dir)
    const {text,url}=tripShare(base,plan,'drive')
    const link=new URL(url)
    assert.equal(link.searchParams.get('line'),symbol)
    assert.equal(link.searchParams.get('from'),String(start))
    const {plan:decoded}=readTrip(net,link.search)
    assert.equal(displayCode(decoded.line.stops[decoded.start].code),number)
    assert.equal(decoded.line.stops[decoded.start+decoded.dir].name,next)
    if(number==='TK28')assert.ok(text.includes(next))
  }
})

test('corrupt, old or ambiguous links have safe, playable defaults',()=>{
  const decode=q=>readTrip(net,'?'+q)
  for(const input of ['','lang=en','photo=0','score=97&error=0&corrected=0&train=77']){
    assert.deepEqual(decode(input),{plan:home(net.G),mode:'map',preset:false})
  }
  for(const line of ['__proto__','constructor','0','unknown','%EA%FE','AY&line=G']){
    const out=decode('line='+line+'&from=0&dir=-1&service=express&mode=drive')
    assert.deepEqual(out.plan,home(net.G))
    assert.equal(out.mode,'map')
  }
  for(const bad of ['','1.2','01','+1','1e1','-1','0xA','23','9007199254740993','13&from=14','%00','NaN']){
    const out=decode('line=FK&from='+bad+'&dir=-1&service=rapid&mode=drive')
    assert.deepEqual(out.plan,home(net.T))
    assert.equal(out.mode,'map')
  }
  assert.deepEqual(decode('line=TK').plan,home(net.E))
  assert.deepEqual(decode('from=13&mode=drive').plan,home(net.G))
  assert.deepEqual(decode('line=mb&from=3').plan,stationRun(net.Mb,3,-1))
  assert.equal(decode('mode=ride').mode,'ride')
  assert.equal(decode('line=AY&from=8&mode=ride&mode=drive').mode,'map')
  for(const suffix of ['dir=2&service=rapid','dir=1&service=__proto__','dir=1&service=rapid&service=local','mode=bad','photo=0&score=99']){
    const out=decode('line=FK&from=14&'+suffix)
    assert.deepEqual(out.plan,stationRun(net.T,14,1))
    assert.equal(out.mode,'map')
  }
  assert.deepEqual(decode('line=FK&from=13&dir=1&service=commuter-rapid').plan,stationRun(net.T,13,1))
  assert.equal(decode('line=FK&from=13&dir=-1&service=commuter-rapid').plan.service.id,'commuter-rapid')
})

test('live and estimated expresses share the last actual call with no ephemeral identity',()=>{
  for(const basis of ['live','pattern','timetable'])for(const dir of [1,-1]){
    const run=stationRun(net.T,dir===1?13:17,dir,'rapid')
    const train={id:'private-id',number:'private-number',type:'快速',basis,dir,line:'T',
      destination:'東京メトロ',destinationIndex:destIndex(run),from:15,to:15+dir,progress:.5,stopIndices:run.service.stopIndices}
    const plan={train,line:net.T,start:15,dir}
    assert.deepEqual(freeRun(plan),run)
    const sim=new Simulation(new Course(net.T,dir,tracks),plan,'ride')
    assert.equal(sim.current.i,run.start)
    for(const mode of ['map','ride','drive']){
      const share=tripShare(base,plan,mode)
      assert.deepEqual(readTrip(net,new URL(share.url).search).plan,run)
      assert.doesNotMatch(JSON.stringify(share),/private-|東京メトロ/)
      checkIdentity(share)
    }
    const other={...plan,train:{...train,type:'東京メトロ',stopIndices:[15,15+dir]}}
    assert.deepEqual(freeRun(other),stationRun(net.T,15,dir))
    checkIdentity(tripShare(base,other,'ride'))
    const unscheduled={...plan,start:run.start,train:{...train,from:run.start,stopIndices:departures(net.T,run.start,dir)[0].stopIndices}}
    assert.deepEqual(freeRun(unscheduled),stationRun(net.T,run.start,dir))
  }
})

test('a result reports the signed error, manual score and assistance, never a score in the URL',()=>{
  const plan=home(net.G)
  for(const lang of ['ja','en']){
    setLanguage(lang)
    const ja=lang==='ja',text=tripShare(base,plan,'drive',[result]).text
    assert.match(text,ja?/銀座 → 京橋.*手動運転/:/Ginza → Kyobashi.*Manual drive/)
    assert.match(text,ja?/97点/:/97 pts/)
    assert.match(text,ja?/誤差 8 cm 手前（−0.08 m）/:/error 8 cm short \(−0.08 m\)/)
    assert.match(text,ja?/ブレーキ補助なし/:/Brake assist off/)
    assert.doesNotMatch(text,/修正|Repositioned/)
    const adjusted={...result,to:10,from:9,name:'日本橋',error:3.21,corrected:true,assisted:true,score:0}
    const auto={...result,automatic:true,score:100}
    const share=tripShare(base,plan,'drive',[auto,result,adjusted])
    assert.match(share.text,ja?/日本橋の停車スコア 0点/:/Nihombashi · 0 pts/)
    assert.match(share.text,ja?/位置修正あり・修正前の誤差 3.21 m 超過（\+321 cm）/:/Repositioned · original error 3.21 m past the mark \(\+321 cm\)/)
    assert.match(share.text,ja?/京橋 → 日本橋.*手動運転/:/Kyobashi → Nihombashi.*Manual drive/)
    assert.doesNotMatch(share.text,/銀座 → 日本橋.*手動運転|Ginza → Nihombashi.*Manual drive/)
    assert.match(share.text,ja?/ブレーキ補助あり/:/Brake assist on/)
    assert.match(share.text,ja?/手動2駅の平均 49点（補助あり1駅・位置修正1駅）/:/2 manual stops · 49 pts \(1 assisted, 1 repositioned\)/)
    assert.equal(share.url,tripURL(base,plan,'drive'))
    assert.match(stopError(-.004),/^0 cm/)
    assert.doesNotMatch(stopError(-.004),/[+−]|long|short/)
    assert.equal(manualStops('drive',[auto,result,adjusted]).average,49)
    checkIdentity(share)
    for(const [mode,stops] of [['ride',[result]],['drive',[auto]],['drive',[result,auto]],['drive',[]],['ride',[auto]]]){
      const routeOnly=tripShare(base,plan,mode,stops)
      assert.doesNotMatch(routeOnly.text,/score|pts|cm|manual|assist|スコア|点|補助|誤差|手動/i)
      assert.equal(routeOnly.url,tripURL(base,plan,mode))
    }
  }
})

test('driving records assistance per leg, original overshoot, and automatic legs across mode changes',()=>{
  const plan=home(net.G),s=new Simulation(new Course(net.G,1,tracks),plan,'drive')
  const depart=()=>{
    if(s.phase==='stopped'){s.useDoor();s.step(2.5)}
    assert.equal(s.phase,'open')
    s.useDoor();s.step(4);s.setNotch(5)
    assert.equal(s.phase,'driving')
  }
  const finish=()=>{
    for(let i=0;i<1600&&s.phase==='driving';i++)s.step(.1)
  }
  depart()
  s.driverAssist=true;s.step(2);s.driverAssist=false
  finish()
  assert.equal(s.phase,'missed')
  const overshoot=-s.remaining
  s.recover()
  const first=s.results[0]
  assert.equal(first.from,8);assert.equal(first.to,9)
  assert.equal(first.assisted,true);assert.equal(first.corrected,true);assert.equal(first.score,0)
  assert.ok(overshoot>1);assert.equal(first.error,overshoot)
  const previous=tripShare(base,plan,'drive',s.results)
  s.driverAssist=true
  assert.deepEqual(tripShare(base,plan,'drive',s.results),previous)
  s.driverAssist=false
  depart();finish();s.recover()
  assert.equal(s.results[1].assisted,false)
  assert.equal(first.assisted,true)
  depart();s.switchMode();s.step(3);s.switchMode()
  s.driverAssist=true;s.setNotch(5);finish()
  assert.equal(s.phase,'stopped')
  assert.equal(s.results[2].automatic,true)
  assert.equal(manualStops('drive',s.results).last,undefined)
  assert.equal(manualStops('drive',s.results).stops.length,2)
  assert.doesNotMatch(tripShare(base,plan,'drive',s.results).text,/score|pts|cm|手動|誤差/i)
})
