import {createServer} from 'vite'
import {readFile} from 'node:fs/promises'
import {pageHTML} from '../src/page-meta.ts'
import {packedCity} from './city-data.mjs'
import {getLive} from '../server/live.mjs'

const port = Number(process.env.PORT || 5287)
const tiles=new Map()
for(const z of [11,13])tiles.set('/data/city'+z+'-delta.bin',await packedCity(z))
const server = await createServer({
  configFile: false,
  // Avoid walking past verification runs and builds before serving the first page.
  server: {host:'127.0.0.1', port, strictPort:true,watch:{ignored:['**/artifacts/**','**/dist/**']}},
  plugins: [{
    name: 'local-operations',
    configureServer(vite) {
      vite.middlewares.use(async (req, res, next) => {
        const path = req.url.split('?')[0]
        if((path==='/'||path==='/index.html')&&['GET','HEAD'].includes(req.method)){
          try{
            const url=new URL(req.url,'http://'+req.headers.host)
            if(!['127.0.0.1','localhost'].includes(url.hostname))return res.writeHead(403).end()
            const shell=await vite.transformIndexHtml('/index.html',await readFile('index.html','utf8'),req.url)
            res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache','Referrer-Policy':'no-referrer'})
            return res.end(pageHTML(shell,url))
          }catch(error){return next(error)}
        }
        if(/^\/manifest(?:-en)?\.webmanifest$/.test(path)){
          res.setHeader('Content-Type','application/manifest+json')
        }
        if(tiles.has(path)){
          res.setHeader('Content-Type','application/octet-stream')
          return res.end(tiles.get(path))
        }
        if (!path.startsWith('/api/')) return next()
        res.setHeader('X-Robots-Tag','noindex, nofollow')
        if (path !== '/api/live' && path !== '/api/health') return res.writeHead(404).end()
        if (!['GET','HEAD'].includes(req.method)) return res.writeHead(405, {Allow:'GET, HEAD'}).end()
        res.setHeader('Cache-Control','no-store')
        res.setHeader('Content-Type','application/json')
        try {
          const data = path === '/api/health' ? {status:'ok'} : await getLive()
          res.end(JSON.stringify(data))
        } catch {
          res.writeHead(503).end(JSON.stringify({error:'feed_unavailable'}))
        }
      })
    }
  }]
})
await server.listen()
server.printUrls()
