import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {Course} from '../src/course.ts'
import {branches,networkFrom,loadNetwork} from '../src/lines.ts'
import {loadTracks,preparation} from '../src/preparation.ts'
import {stationStyle,platformFinishes} from '../src/scene/finishes.ts'

const data=name=>JSON.parse(readFileSync(new URL('../public/data/'+name+'.json',import.meta.url),'utf8'))
const tracks=data('courses'),network=networkFrom(data('rail'))
const tasks=['engine','tracks','surfaces','scenery','ads','fonts','lighting','train','platform','shaders','frame','audio','ready']

test('parallel jobs have a single monotonic, bounded progress value and a real completion barrier',()=>{
  for(const last of tasks){
    const seen=[]
    const report=preparation((percent,ja,en)=>{
      assert.ok(ja&&en&&ja!==en)
      seen.push(percent)
    })
    assert.deepEqual(seen,[0])
    for(const task of tasks.toReversed()){
      report(task,NaN);report(task,Infinity);report(task,-1)
      report(task,.5);report(task,.2)
      if(task!==last)report(task)
    }
    assert.ok(seen.every((n,i)=>n>=0&&n<100&&Number.isInteger(n)&&(!i||n>=seen[i-1])))
    report(last)
    assert.equal(seen.at(-1),100)
    const count=seen.length
    report(last);report(last,2)
    assert.equal(seen.length,count)
  }
})

test('the first network response is consumed once without a second fetch',async()=>{
  const response=Response.json(data('rail'))
  const result=await loadNetwork(Promise.resolve(response))
  assert.equal(response.bodyUsed,true)
  assert.deepEqual(Object.keys(result),branches)
  await assert.rejects(loadNetwork(Promise.resolve(null)))
  await assert.rejects(loadNetwork(Promise.resolve(new Response('',{status:503}))))
})

test('cancelled or incomplete track loads cannot poison a retry',async t=>{
  const request=new AbortController()
  let calls=0
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.equal(url,'/data/courses.json')
    calls++
    if(calls===1)request.abort()
    if(calls===2)return Response.json({...tracks,T:[]})
    if(calls===3)return new Response('',{status:503})
    assert.ok(init.signal)
    return Response.json(tracks)
  })
  await loadTracks(request.signal)
  const signal=new AbortController().signal
  await assert.rejects(loadTracks(signal))
  await assert.rejects(loadTracks(signal))
  const first=await loadTracks(signal)
  assert.equal(await loadTracks(signal),first)
  assert.equal(calls,4)
})

test('all 14 routes in both directions retain outdoor scenery wherever a train or visible track may reach it',()=>{
  const underground=[]
  for(const code of branches)for(const dir of [1,-1]){
    const c=new Course(network[code],dir,tracks)
    const outside=c.needsExterior(0,c.length)
    if(!outside&&dir===1)underground.push(code)
    for(let i=0;i<c.stations.length-1;i++){
      const a=c.stations[i].d,b=c.stations[i+1].d
      const finishes=platformFinishes(c,a,b)
      for(const st of c.stations){
        if(st.d<a-290||st.d>b+680+120)continue
        assert.ok(finishes.has(stationStyle(code,st).wall))
        if(st.stop.code==='G01')assert.ok(finishes.has('porcelain'))
      }
      if(c.needsExterior(a,b))continue
      // Rear coach, portal ahead, track batches and possible overrun.
      for(let d=a-c.halfTrain-415;d<=b+c.halfTrain+550;d+=2)
        if(!c.tunnel(d))assert.fail([code,dir,i,d].join(' '))
    }
    if(code==='G'){
      const ginza=c.stations.find(st=>st.stop.name==='銀座')
      assert.equal(c.needsExterior(ginza.d,c.length),dir===-1)
      assert.ok(outside)
    }
    if(code==='T'&&dir===1){
      const start=c.stations.find(st=>st.stop.name==='南砂町').d
      assert.ok(c.needsExterior(start,c.length))
      assert.deepEqual([...platformFinishes(c,start,c.length)],['tile'])
    }
  }
  assert.deepEqual(underground.sort(),['A','E','Mb','N','Z'])
})
