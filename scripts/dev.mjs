import {createServer} from 'vite'
import {packedCity} from './city-data.mjs'
import {getLive} from '../server/live.mjs'

const port = Number(process.env.PORT || 5287)
const tiles=new Map()
for(const z of [11,13])tiles.set('/data/city'+z+'-delta.bin',await packedCity(z))
const server = await createServer({
  configFile: false,
  server: {host:'127.0.0.1', port, strictPort:true},
  plugins: [{
    name: 'local-operations',
    configureServer(vite) {
      vite.middlewares.use(async (req, res, next) => {
        const path = req.url.split('?')[0]
        if(tiles.has(path)){
          res.setHeader('Content-Type','application/octet-stream')
          return res.end(tiles.get(path))
        }
        if (path !== '/api/live' && path !== '/api/health') return next()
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
