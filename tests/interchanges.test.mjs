import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {networkFrom} from '../src/lines.ts'
import {interchanges} from '../src/interchanges.ts'

const net=networkFrom(JSON.parse(readFileSync(new URL('../public/data/rail.json',import.meta.url))))
const key=({line,start,dir})=>line.code+start+(dir===1?'+':'-')
const choices=(code,start,dir=1)=>interchanges(net,net[code],start,dir).map(key)

test('the opposite platform comes first, followed by departures at the hub',()=>{
  assert.deepEqual(choices('G',8),['G8-','M15+','M15-','H8+','H8-','Y18+','Y18-'])
  assert.deepEqual(choices('T',8,-1),['T8+','M17+','M17-','C10+','C10-','Z7+','Z7-','I8+','I8-'])
  assert.deepEqual(choices('T',13),['T13-'])
  assert.deepEqual(choices('T',22),['T22-'])
  assert.deepEqual(choices('T',22,-1),[])
  assert.deepEqual(choices('T',23),[])
})

test('Tochomae occurrences and both Nakano-sakaue routes keep their own start indices',()=>{
  assert.deepEqual(choices('E',0),['E28+','E28-'])
  assert.deepEqual(choices('E',28,-1),['E28+','E0+'])
  assert.deepEqual(choices('M',5),['M5-','E30+','E30-','Mb3-'])
  assert.deepEqual(choices('Mb',3,-1),['M5+','M5-','E30+','E30-'])
  assert.deepEqual(choices('E',30),['E30-','M5+','M5-','Mb3-'])
})

test('only designated station pairs connect, including the two Shinjuku stops',()=>{
  assert.deepEqual(choices('M',7),['M7-','S0+','E27+','E27-','E1+','E1-'])
  assert.deepEqual(choices('E',1),['E1-','M7+','M7-'])
  assert.deepEqual(choices('E',27),['E27-','M7+','M7-','S0+'])
  assert.deepEqual(choices('S',0),['M7+','M7-','E27+','E27-'])
  assert.deepEqual(choices('C',11),['C11-','M18+','M18-','S6+','S6-'])
  assert.deepEqual(choices('M',19),['M19-']) // Ochanomizu is not Shin-ochanomizu.
  assert.deepEqual(choices('A',14),['A14-','S8+','S8-'])
})

test('every departure has unique, reciprocal, boardable alternatives with no carried train or service',()=>{
  const platforms=new Map()
  for(const line of Object.values(net))for(const start of line.stops.keys())for(const dir of [1,-1]){
    if(!line.stops[start+dir])continue
    const from=key({line,start,dir})
    const options=interchanges(net,line,start,dir)
    const ids=new Set(options.map(key))
    assert.equal(ids.size,options.length,from)
    assert.ok(!ids.has(from),from)
    if(line.stops[start-dir])assert.equal(key(options[0]),key({line,start,dir:-dir}))
    for(const option of options){
      assert.equal(option.train,undefined)
      assert.equal(option.service,undefined)
      assert.equal(option.line,net[option.line.code])
    }
    platforms.set(from,ids)
  }
  assert.equal(platforms.size,558)
  for(const [from,ids] of platforms)for(const to of ids){
    assert.ok(platforms.get(to)?.has(from),from+' ↔ '+to)
  }
})
