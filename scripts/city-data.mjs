import {readFile,writeFile} from 'node:fs/promises'
import {gzipSync,gunzipSync} from 'node:zlib'
import {packCity} from '../src/city-tiles.ts'

// The original ODbL files remain available. Build a separate transport copy.
export async function packedCity(zoom){
  const source=await readFile('public/data/city'+zoom+'.bin')
  const raw=gunzipSync(source)
  return gzipSync(packCity(new Int16Array(raw.buffer,raw.byteOffset,raw.byteLength/2)),{level:9})
}

export async function writeCityFiles(){
  for(const zoom of [11,13]){
    const bytes=await packedCity(zoom)
    await writeFile('dist/client/data/city'+zoom+'-delta.bin',bytes)
  }
}
