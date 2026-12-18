import {getLive} from '../server/live.mjs'
import shell from 'virtual:game-index'
import {pageHTML} from '../src/page-meta.ts'

const headers={
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'Permissions-Policy':'camera=(), microphone=(), geolocation=()'
}
const privateHeaders={...headers,'X-Robots-Tag':'noindex, nofollow','Cache-Control':'no-store'}
const assets=/^\/(?:assets|art|audio|data|materials|licenses|icons)\/|^\/(?:mark\.svg|robots\.txt|manifest(?:-en)?\.webmanifest)$/

export default {
  async fetch(request,env){
    const url=new URL(request.url),path=url.pathname,head=request.method==='HEAD'
    const json=(data,status=200)=>new Response(head?null:JSON.stringify(data),{
      status,headers:{...privateHeaders,'Content-Type':'application/json'}
    })
    if(request.method!=='GET'&&!head)return new Response(null,{status:405,headers:{...privateHeaders,Allow:'GET, HEAD'}})
    if(path==='/api/health')return json({app:'Tokyo Subway Simulator',status:'ok'})
    if(path==='/api/live'){
      try{return json(await getLive())}
      catch{return json({error:'feed_unavailable'},503)}
    }
    if(path==='/'||path==='/index.html'){
      return new Response(head?null:pageHTML(shell,url),{headers:{...headers,
        'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'}})
    }
    if(env?.ASSETS&&assets.test(path))return env.ASSETS.fetch(request)
    return new Response(head?null:'Not found',{status:404,headers:{...privateHeaders,'Content-Type':'text/plain; charset=utf-8'}})
  }
}
