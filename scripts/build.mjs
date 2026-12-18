import {build} from 'vite'
import {writeCityFiles} from './city-data.mjs'
import {readFile,writeFile,copyFile} from 'node:fs/promises'
import {resolve} from 'node:path'

const common={configFile:false,logLevel:'warn'}
// The map entry is already evaluated before the platform can be opened.
// Preloading it again causes an extra transfer in WebKit. Keep the platform
// chunk, its styles and the normal game's dependency list unchanged.
const modulePreload={resolveDependencies(file,deps){
  return file.startsWith('assets/platform-mode-')?deps.filter(path=>!/^assets\/index-[\w-]+\.js$/.test(path)):deps
}}
await build({...common,build:{outDir:'dist/client',emptyOutDir:true,chunkSizeWarningLimit:950,target:'es2022',modulePreload}})
await copyFile('LICENSE','dist/client/licenses/MIT.txt')
await copyFile('ASSETS.md','dist/client/licenses/ASSETS.md')
await writeCityFiles()
const shell=await readFile('dist/client/index.html','utf8')
await build({...common,publicDir:false,plugins:[{
  name:'embedded-index',
  resolveId(id){if(id==='virtual:game-index')return '\0game-index'},
  load(id){if(id==='\0game-index')return 'export default '+JSON.stringify(shell)}
}],build:{
  outDir:'dist/server',emptyOutDir:true,target:'es2022',minify:true,
  lib:{entry:resolve('worker/index.js'),formats:['es'],fileName:()=> 'index.js'},
  rolldownOptions:{output:{codeSplitting:false}}
}})
const code=await readFile('dist/server/index.js','utf8')
if(code.includes('node:fs')||code.includes('node:zlib')||code.includes('process.env.')||code.includes('__vite-browser-external'))
  throw Error('Server build contains local-only runtime dependencies')
await writeFile('dist/server/wrangler.json',JSON.stringify({name:'tokyo-railways',main:'index.js',
 compatibility_date:'2026-05-01',assets:{directory:'../client',binding:'ASSETS',run_worker_first:['/','/index.html']}}))
console.log('Client and Worker ready. Worker bytes',Buffer.byteLength(code))
