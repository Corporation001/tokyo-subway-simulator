import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {gunzipSync} from 'node:zlib'
import {packedCity} from '../scripts/city-data.mjs'
import {cityPages} from '../src/city-tiles.ts'

for(const zoom of [11,13])test('every packed city tile at zoom '+zoom+' reconstructs the original coordinates',async()=>{
  const source=readFileSync(new URL('../public/data/city'+zoom+'.bin',import.meta.url))
  const compressed=await packedCity(zoom)
  assert.ok(compressed.length<source.length)
  const original=gunzipSync(source)
  const tiles=cityPages(gunzipSync(compressed))
  let bytes=0
  assert.ok(tiles.length>0)
  for(const t of tiles){
    const words=t.read(),raw=Buffer.from(words.buffer)
    assert.deepEqual([t.z,t.x,t.y],[zoom,words[1],words[2]])
    assert.ok(original.subarray(bytes,bytes+raw.length).equals(raw))
    bytes+=raw.length
  }
  assert.equal(bytes,original.length)
})
