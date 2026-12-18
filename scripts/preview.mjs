// Loopback-only preview of the same ESM Worker and immutable browser build.
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve,sep,extname} from 'node:path'
import {Readable} from 'node:stream'
import {pathToFileURL} from 'node:url'
const types={'.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.json':'application/json',
 '.webmanifest':'application/manifest+json',
 '.woff2':'font/woff2','.js':'text/javascript; charset=utf-8','.css':'text/css','.wav':'audio/wav','.txt':'text/plain; charset=utf-8','.md':'text/plain; charset=utf-8'}
export async function preview(dist,port){
  const root=resolve(dist,'client')
  const {default:worker}=await import(pathToFileURL(resolve(dist,'server/index.js')).href)
  const env={ASSETS:{async fetch(request){
    const p=decodeURIComponent(new URL(request.url).pathname)
    const file=resolve(root,'.'+p)
    if(!file.startsWith(root+sep)||p.includes(':')||p.includes('\\'))return new Response(null,{status:404})
    try{return new Response(await readFile(file),{headers:{'content-type':types[extname(file)]||'application/octet-stream'}})}
    catch{return new Response(null,{status:404})}
  }}}
  const server=createServer(async (req,res)=>{
    try{
      const url=new URL(req.url,'http://'+req.headers.host)
      if(!['127.0.0.1','localhost'].includes(url.hostname))return res.writeHead(403).end()
      const request=new Request(url,{method:req.method})
      const reply=await worker.fetch(request,env,{})
      res.writeHead(reply.status,Object.fromEntries(reply.headers))
      if(reply.body&&req.method!=='HEAD')Readable.fromWeb(reply.body).pipe(res)
      else res.end()
    }catch{res.writeHead(500);res.end()}
  })
  await new Promise((ok,fail)=>server.once('error',fail).listen(port,'127.0.0.1',ok))
  return server
}
if(import.meta.main){
  const server=await preview('dist',Number(process.env.PORT||5287))
  console.log('Tokyo Subway Simulator http://127.0.0.1:'+server.address().port+'/')
}
