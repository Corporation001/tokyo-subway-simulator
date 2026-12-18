import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {branches,networkFrom} from '../src/lines.ts'
import {departures,stationRun} from '../src/services.ts'
import {readTrip} from '../src/trip-links.ts'
import {RecordBook,coverage,historyLimit,recordKey} from '../src/records.ts'

const net=networkFrom(JSON.parse(readFileSync(new URL('../public/data/rail.json',import.meta.url))))
const ginza=stationRun(net.G,8,1)
const prefs={'ts:prefs:v1':'{"mascon":"buttons","volume":0.42}','ts:language:v1':'en'}
function store(){
  const data=new Map(Object.entries(prefs))
  return {
    data,
    getItem:key=>data.get(key)??null,
    setItem:(key,value)=>data.set(key,String(value)),
    removeItem:key=>data.delete(key)
  }
}
function finish(book,plan,from,to,options={},metres=640,firstFull){
  const result={from,to,name:plan.line.stops[to].name,time:65,maxSpeed:52,
    score:97,error:-.08,corrected:false,automatic:false,assisted:false,...options}
  return book.arrive(plan,result,metres,firstFull)
}
const auto={automatic:true,score:100,error:0}
const unchanged={score:false,error:false,legScore:false,legError:false}
const improved={score:true,error:true,legScore:true,legError:true}

test('opening a trip and reading an empty book never writes records or preferences',()=>{
  const storage=store(),book=new RecordBook(net,storage)
  assert.equal(recordKey,'ts:records:v1')
  const {plan}=readTrip(net,'?line=FK&from=13&dir=1&service=rapid&mode=drive&score=100')
  assert.equal(plan.service.id,'rapid')
  const {recent,lines}=book.read()
  assert.deepEqual(recent,[])
  assert.deepEqual(Object.keys(lines).sort(),[...branches].sort())
  for(const code of branches){
    assert.deepEqual(coverage(lines[code]),{total:net[code].stops.length-1,covered:0,ride:0,drive:0})
    assert.equal(lines[code].metres,0)
    assert.deepEqual(lines[code].legs,[])
  }
  assert.deepEqual(Object.fromEntries(storage.data),prefs)
})

test('invalid arrival indices, distances and grades cannot write or award progress',()=>{
  const storage=store(),book=new RecordBook(net,storage)
  for(const bad of [{from:-1},{from:8.5},{to:8},{to:7},{to:999},{score:101},{score:-1},{error:NaN}]){
    assert.deepEqual(finish(book,ginza,8,9,bad),unchanged)
  }
  for(const distance of [0,-1,NaN,Infinity])assert.deepEqual(finish(book,ginza,8,9,{},distance),unchanged)
  for(const first of [7,10])assert.deepEqual(finish(book,ginza,8,9,{},640,first),unchanged)
  assert.deepEqual(book.read(),new RecordBook(net,store()).read())
  assert.deepEqual(Object.fromEntries(storage.data),prefs)
})

test('local arrivals cover 279 sections across 293 visits in both directions without double counting',()=>{
  const storage=store(),book=new RecordBook(net,storage)
  let sections=0
  for(const code of branches){
    const line=net[code],n=line.stops.length-1
    sections+=n
    for(const dir of [1,-1]){
      const plan=stationRun(line,dir===1?0:n,dir)
      for(let from=plan.start;line.stops[from+dir];from+=dir){
        finish(book,plan,from,from+dir,dir===1?auto:{},dir===1?720:735)
      }
    }
  }
  const {lines}=new RecordBook(net,storage).read()
  for(const code of branches){
    const line=lines[code],n=net[code].stops.length-1
    assert.deepEqual(coverage(line),{total:n,covered:n,ride:n,drive:n},code)
    assert.deepEqual(line.ride,Array(n).fill(1))
    assert.deepEqual(line.drive,Array(n).fill(2))
    assert.equal(line.rides,n)
    assert.equal(line.drives,n)
    assert.equal(line.metres,(720+735)*n)
    assert.equal(line.legs.length,2*n)
  }
  assert.equal(branches.length,14)
  assert.equal(sections,279)
  assert.equal(sections+branches.length,293)
})

test('every fast departure covers exactly the adjacent sections between its calls, with one arrival',()=>{
  const patterns=new Set()
  let count=0
  for(const code of branches)for(const from of net[code].stops.keys())for(const dir of [1,-1]){
    const line=net[code]
    for(const {id,stopIndices} of departures(line,from,dir).slice(1)){
      const storage=store(),book=new RecordBook(net,storage),to=stopIndices[1]
      const n=line.stops.length-1,length=Math.abs(to-from),first=Math.min(from,to)
      finish(book,stationRun(line,from,dir,id),from,to,auto)
      const {lines,recent}=new RecordBook(net,storage).read(),stats=lines[code]
      assert.deepEqual(stats.ride,Array(n).fill(0).fill(dir===1?1:2,first,first+length))
      assert.deepEqual(coverage(stats),{total:n,covered:length,ride:length,drive:0})
      assert.equal(stats.legs.length,1)
      assert.equal(stats.rides,1)
      assert.deepEqual(recent.map(e=>[e.code,e.from,e.to,e.service]),[[code,from,to,id]])
      assert.doesNotMatch(storage.getItem(recordKey),/東京メトロ|都営|Fライナー|S-TRAIN|THライナー|エアポート快特/)
      patterns.add([code,dir,id].join('/'))
      count++
    }
  }
  assert.equal(patterns.size,19)
  assert.equal(count,134)
})

test('direction, mode and service are independent when several trips share track',()=>{
  const storage=store(),book=new RecordBook(net,storage)
  for(const dir of [1,-1]){
    const from=dir===1?13:17,to=dir===1?17:13
    const plan=stationRun(net.T,from,dir,'rapid')
    finish(book,plan,from,to,auto,4050)
    finish(book,plan,from,to,{},4060)
  }
  for(const id of ['rapid','local'])finish(book,stationRun(net.T,12,1,id),12,13,auto,850)
  const {T}=new RecordBook(net,storage).read().lines
  assert.deepEqual(coverage(T),{total:22,covered:5,ride:5,drive:4})
  assert.deepEqual(T.ride.slice(12,18),[1,3,3,3,3,0])
  assert.deepEqual(T.drive.slice(12,18),[0,3,3,3,3,0])
  assert.deepEqual(T.legs.map(l=>[l.from,l.to,l.service,l.rides,l.drives,l.metres]).sort(),[
    [12,13,'local',1,0,850],[12,13,'rapid',1,0,850],[13,17,'rapid',1,1,8110],[17,13,'rapid',1,1,8110]
  ])
})

test('boarding mid-run credits only complete sections and keeps feed details out of storage',()=>{
  for(const [from,to,firstFull] of [[13,17,16],[17,13,15],[13,17,17]]){
    const storage=store(),book=new RecordBook(net,storage),dir=Math.sign(to-from)
    const {service}=stationRun(net.T,from,dir,'rapid')
    const train={id:'private-id',number:'private-number',line:'T',basis:'live',dir,type:service.type,
      destination:'東京メトロ',destinationIndex:service.stopIndices.at(-1),stopIndices:service.stopIndices,
      from:firstFull-dir,to:firstFull,progress:.5}
    finish(book,{line:net.T,start:train.from,dir,train},from,to,auto,432,firstFull)
    const {lines:{T},recent}=new RecordBook(net,storage).read()
    assert.deepEqual(T.ride,Array(22).fill(0).fill(dir===1?1:2,Math.min(to,firstFull),Math.max(to,firstFull)))
    assert.equal(T.metres,432)
    assert.equal(T.rides,1)
    assert.equal(recent[0].partial,true)
    assert.equal(recent[0].service,'rapid')
    assert.doesNotMatch(storage.getItem(recordKey),/private-|東京メトロ|東西線|Tozai Line/)
  }
})

test('both Tochomae visits and the branch junction keep distinct line and station indices',()=>{
  const storage=store(),book=new RecordBook(net,storage)
  const legs=[['E',0,1],['E',28,29],['E',27,28],['Mb',3,2],['M',5,4]]
  for(const [code,from,to] of legs)finish(book,stationRun(net[code],from,Math.sign(to-from)),from,to)
  const {lines:{E,Mb,M},recent}=new RecordBook(net,storage).read()
  assert.deepEqual(recent.map(e=>[e.code,e.from,e.to]),legs.reverse())
  assert.equal(coverage(E).covered,3)
  assert.deepEqual([E.drive[0],E.drive[27],E.drive[28]],[1,1,1])
  assert.deepEqual(Mb.drive,[0,0,2])
  assert.equal(M.drive[4],2)
  assert.equal(coverage(M).covered,1)
})

test('manual score and absolute error improve independently for each line, leg and assistance setting',()=>{
  const storage=store(),book=new RecordBook(net,storage)
  const stop=(score,error,assisted=false)=>finish(book,ginza,8,9,{score,error,assisted})
  assert.deepEqual(stop(86,-.4),improved)
  assert.deepEqual(stop(82,.02),{...unchanged,error:true,legError:true})
  assert.deepEqual(stop(93,-.2),{...unchanged,score:true,legScore:true})
  assert.deepEqual(stop(93,-.02),unchanged)
  assert.deepEqual(stop(73,-.11,true),improved)
  assert.deepEqual(stop(83,.15,true),{...unchanged,score:true,legScore:true})
  assert.deepEqual(finish(book,ginza,9,10,{score:80,error:.3}),{...unchanged,legScore:true,legError:true})
  const {G}=new RecordBook(net,storage).read().lines
  for(const stats of [G,G.legs.find(l=>l.from===8)]){
    assert.equal(stats.manual.score.score,93)
    assert.equal(stats.manual.score.error,-.2)
    assert.equal(stats.manual.error.error,.02)
    assert.equal(stats.manual.error.score,82)
    assert.equal(stats.assisted.score.score,83)
    assert.equal(stats.assisted.error.error,-.11)
  }
  assert.equal(G.legs.find(l=>l.from===9).manual.score.score,80)
})

test('a higher score with an equal absolute error preserves the original signed error across reloads',()=>{
  const storage=store(),book=new RecordBook(net,storage)
  finish(book,ginza,8,9,{score:81,error:.05})
  assert.deepEqual(finish(book,ginza,8,9,{score:96,error:-.05}),{...unchanged,score:true,legScore:true})
  for(const source of [book,new RecordBook(net,storage)]){
    const {G}=source.read().lines
    for(const stats of [G,G.legs[0]]){
      assert.equal(stats.manual.score.error,-.05)
      assert.equal(stats.manual.error.error,.05)
    }
  }
})

test('a returning leg cannot take a tied line record even if the device clock moved backwards',t=>{
  let now=Date.now()
  t.mock.method(Date,'now',()=>--now)
  const storage=store(),book=new RecordBook(net,storage)
  finish(book,ginza,8,9,{score:80,error:.25,assisted:true})
  finish(book,ginza,9,10,{score:95,error:-.04,assisted:true})
  const tie=finish(book,ginza,8,9,{score:95,error:.04,assisted:true})
  assert.deepEqual(tie,{...unchanged,legScore:true,legError:true})
  for(const source of [book,new RecordBook(net,storage)]){
    const {G}=source.read().lines
    assert.equal(G.assisted.score.from,9)
    assert.equal(G.assisted.error.from,9)
    assert.equal(G.legs.find(l=>l.from===8).assisted.score.score,95)
  }
})

test('automatic and repositioned arrivals count for history and distance but never enter either best',()=>{
  const storage=store(),book=new RecordBook(net,storage)
  for(const assisted of [true,false]){
    assert.deepEqual(finish(book,ginza,8,9,{...auto,assisted},601),unchanged)
    assert.deepEqual(finish(book,ginza,8,9,{corrected:true,score:0,error:2.8,assisted},619),unchanged)
  }
  const {lines:{G},recent}=new RecordBook(net,storage).read()
  for(const stats of [G,G.legs[0]]){
    assert.equal(stats.rides,2)
    assert.equal(stats.drives,2)
    assert.equal(stats.metres,2440)
    for(const best of [stats.manual,stats.assisted]){
      assert.equal(best.score,undefined)
      assert.equal(best.error,undefined)
    }
  }
  assert.deepEqual(recent.map(e=>[e.automatic,e.corrected,e.assisted,e.error]),[
    [false,true,false,2.8],[true,false,false,0],[false,true,true,2.8],[true,false,true,0]
  ])
})

test('trimming recent stops preserves all-time distance, coverage, counts and personal bests on reload',()=>{
  const storage=store(),book=new RecordBook(net,storage)
  assert.equal(historyLimit,50)
  finish(book,ginza,8,9,{score:100,error:0},600)
  for(let i=1;i<=historyLimit+3;i++)finish(book,ginza,9,10,auto,700+i)
  const {lines:{G},recent}=new RecordBook(net,storage).read(),n=historyLimit+3
  assert.deepEqual(recent.map(e=>e.metres),Array.from({length:historyLimit},(_,i)=>700+n-i))
  assert.equal(G.rides,n)
  assert.equal(G.drives,1)
  assert.equal(G.metres,600+n*700+n*(n+1)/2)
  assert.equal(coverage(G).covered,2)
  assert.equal(G.legs.find(l=>l.from===9).rides,n)
  for(const stats of [G,G.legs.find(l=>l.from===8)]){
    assert.equal(stats.manual.score.score,100)
    assert.equal(stats.manual.error.error,0)
  }
})

test('invalid JSON and unsafe values yield a usable empty book without writing until arrival',()=>{
  const empty=new RecordBook(net,store()).read()
  for(const raw of ['{','null','42','[]','{"lines":null,"recent":[null]}',
    '{"lines":{"G":{"rides":-1,"metres":1e999,"drive":[9],"legs":[false]}},"recent":[{"code":"constructor","from":-1,"to":999}]}',
    '{"lines":{"__proto__":{"rides":99}},"recent":[{"code":"__proto__","service":"<script>"}]}']){
    const storage=store()
    storage.setItem(recordKey,raw)
    const book=new RecordBook(net,storage)
    assert.deepEqual(book.read(),empty)
    assert.equal(storage.getItem(recordKey),raw)
    finish(book,ginza,8,9)
    const {recent,lines}=new RecordBook(net,storage).read()
    assert.equal(recent.length,1)
    assert.equal(lines.G.drives,1)
    assert.equal(lines.G.metres,640)
  }
})

test('a damaged entry in an otherwise valid save cannot inject labels or unearned bests',()=>{
  const storage=store(),book=new RecordBook(net,storage)
  finish(book,ginza,8,9)
  finish(book,stationRun(net.T,13,1,'rapid'),13,17,auto)
  const good=JSON.parse(storage.getItem(recordKey))
  for(const [field,value] of [['score',101],['code','constructor'],['service','<script>'],['automatic','false']]){
    const raw=JSON.stringify(good,(_,item)=>item?.code==='G'?{...item,[field]:value}:item)
    storage.setItem(recordKey,raw)
    const {recent,lines}=new RecordBook(net,storage).read()
    assert.deepEqual(recent.map(e=>e.code),['T'])
    assert.equal(lines.T.rides,1)
    for(const stats of [lines.G,lines.G.legs[0]]){
      assert.equal(stats.manual.score,undefined)
      assert.equal(stats.manual.error,undefined)
    }
    assert.equal(storage.getItem(recordKey),raw)
  }
})

test('storage access denied leaves a usable session and reports a failed disk clear',()=>{
  const denied=()=>{throw new DOMException('Blocked','SecurityError')}
  const book=new RecordBook(net,{getItem:denied,setItem:denied,removeItem:denied})
  assert.deepEqual(book.read().recent,[])
  assert.equal(book.temporary,true)
  assert.deepEqual(finish(book,ginza,8,9),improved)
  finish(book,ginza,9,10,auto)
  assert.equal(book.read().lines.G.metres,1280)
  assert.equal(book.read().recent.length,2)
  assert.equal(book.clear(),false)
  assert.deepEqual(book.read(),new RecordBook(net,store()).read())
})

test('a full storage quota retains previous saves and subsequent arrivals in memory',()=>{
  const storage=store(),book=new RecordBook(net,storage)
  finish(book,ginza,8,9)
  const saved=storage.getItem(recordKey)
  storage.setItem=()=>{throw new DOMException('Full','QuotaExceededError')}
  finish(book,ginza,9,10,auto)
  finish(book,ginza,10,11,auto)
  assert.equal(book.temporary,true)
  const {recent,lines:{G}}=book.read()
  assert.equal(recent.length,3)
  assert.equal(G.rides,2)
  assert.equal(G.drives,1)
  assert.equal(G.manual.score.score,97)
  assert.equal(storage.getItem(recordKey),saved)
  assert.equal(new RecordBook(net,storage).read().recent.length,1)
  assert.equal(book.clear(),true)
  assert.deepEqual(Object.fromEntries(storage.data),prefs)
})

test('another tab sees updates and clear without overwriting an earlier arrival or user settings',()=>{
  const storage=store(),a=new RecordBook(net,storage),b=new RecordBook(net,storage)
  assert.deepEqual(b.read().recent,[])
  finish(a,ginza,8,9)
  finish(b,ginza,9,10,auto)
  assert.deepEqual(a.read().recent.map(e=>e.from),[9,8])
  assert.equal(a.temporary,false)
  assert.equal(a.clear(),true)
  assert.deepEqual(Object.fromEntries(storage.data),prefs)
  const empty=new RecordBook(net,store()).read()
  assert.deepEqual(a.read(),empty)
  assert.deepEqual(b.read(),empty)
  assert.deepEqual(new RecordBook(net,storage).read(),empty)
  assert.deepEqual(finish(b,ginza,8,9),improved)
  assert.equal(a.read().lines.G.drives,1)
  assert.equal(a.read().lines.G.rides,0)
})
