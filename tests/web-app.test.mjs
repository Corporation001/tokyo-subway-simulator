import {after,mock,test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {pageMeta} from '../src/page-meta.ts'
import {meta as lines} from '../src/lines.ts'

const file=path=>new URL('../'+path,import.meta.url)
const text=path=>readFileSync(file(path),'utf8')
const shell=text('index.html')
const origin='https://game.example.invalid'
const manifests={ja:'/manifest.webmanifest',en:'/manifest-en.webmanifest'}

// Exercise the real Worker without a build. Only its bundled HTML import
// and the live feed are supplied here. Fail even if a fetch error is caught.
const network=mock.method(globalThis,'fetch',async()=>{throw Error('Unexpected network request')})
after(()=>{
  const calls=network.mock.callCount()
  network.mock.restore()
  assert.equal(calls,0)
})
const moduleURL=source=>'data:text/javascript,'+encodeURIComponent(source)
const feedURL=moduleURL('export const feed={read:()=>({now:42,trains:[],estimates:[]})}; export const getLive=()=>feed.read()')
const {feed}=await import(feedURL)
const hooks=registerHooks({
  resolve(id,context,next){
    if(id==='virtual:game-index')return {shortCircuit:true,url:moduleURL('export default '+JSON.stringify(shell))}
    if(id==='../server/live.mjs')return {shortCircuit:true,url:feedURL}
    return next(id,context)
  }
})
const {default:worker}=await import('../worker/index.js').finally(()=>hooks.deregister())

// Only allow the expected public files. No HTTP server or external assets.
const env={ASSETS:{fetch(request){
  const {pathname}=new URL(request.url)
  assert.match(pathname,/^\/(?:robots\.txt|manifest(?:-en)?\.webmanifest|icons\/[\w.-]+\.png)$/)
  const body=readFileSync(file('public'+pathname))
  const type=pathname.endsWith('.png')?'image/png':pathname.endsWith('.txt')?'text/plain':'application/manifest+json'
  return new Response(request.method==='HEAD'?null:body,{headers:{'Content-Type':type}})
}}}
const request=(path,method='GET',base=origin)=>worker.fetch(new Request(base+path,{method}),env)
async function getAndHead(path,status=200,base=origin){
  const get=await request(path,'GET',base),head=await request(path,'HEAD',base)
  assert.equal(get.status,status,path)
  assert.equal(head.status,status,'HEAD '+path)
  assert.equal(head.body,null,'HEAD '+path)
  for(const key of ['content-type','cache-control','x-robots-tag','x-content-type-options','referrer-policy','permissions-policy']){
    assert.equal(head.headers.get(key),get.headers.get(key),key+' on HEAD '+path)
  }
  return get
}
function secure({headers}){
  assert.equal(headers.get('x-content-type-options'),'nosniff')
  assert.equal(headers.get('referrer-policy'),'no-referrer')
  const policy=headers.get('permissions-policy').replaceAll(' ','').split(',')
  for(const key of ['camera','microphone','geolocation'])assert.ok(policy.includes(key+'=()'),key)
}

// The project shell quotes its attributes. Read tags independently of
// attribute order and reject duplicate values, including stale translations.
function tags(html,tag){
  return [...html.matchAll(new RegExp('<'+tag+'\\b[^>]*>','ig'))].map(([s])=>
    Object.fromEntries([...s.matchAll(/([\w-]+)\s*=\s*(["'])(.*?)\2/g)].map(([,key,,value])=>[key,value.replaceAll('&amp;','&')])))
}
function one(list,fields){
  const matches=list.filter(item=>Object.entries(fields).every(([key,value])=>item[key]===value))
  assert.equal(matches.length,1,JSON.stringify(fields))
  return matches[0]
}
function fictional(lang,value){
  assert.doesNotMatch(value,/東京メトロ|東京地下鉄|都営|東京都交通局|Tokyo Metro|Toei|Fライナー|THライナー|S-TRAIN|エアポート快特/i)
  for(const [ja,en] of Object.values(lines))assert.ok(!value.includes(ja+'線')&&!value.includes(en+' Line'),ja)
  assert.match(value,lang==='ja'?/非公式/:/unofficial/i)
  assert.match(value,lang==='ja'?/個人制作/:/fan project|independent|personal/i)
  assert.match(value,lang==='ja'?/架空/:/fictional/i)
}
function page(html,lang,base=''){
  const meta=pageMeta[lang],links=tags(html,'link'),metadata=tags(html,'meta')
  assert.equal(one(tags(html,'html'),{lang}).class,'fictional')
  assert.doesNotMatch(html,/\bnoindex\b/i)
  for(const tag of metadata.filter(m=>/^(?:robots|googlebot)$/i.test(m.name))){
    assert.doesNotMatch(tag.content,/\bnone\b/i)
  }
  assert.deepEqual([...html.matchAll(/<title>(.*?)<\/title>/gi)].map(m=>m[1]),[meta.title])
  assert.equal(one(metadata,{name:'description'}).content,meta.description)
  assert.equal(one(metadata,{name:'application-name'}).content,meta.title)
  assert.equal(one(metadata,{name:'apple-mobile-web-app-title'}).content,meta.short)
  for(const name of ['mobile-web-app-capable','apple-mobile-web-app-capable']){
    assert.equal(one(metadata,{name}).content,'yes')
  }
  assert.equal(one(metadata,{name:'theme-color'}).content,'#0c1017')
  assert.equal(one(metadata,{name:'referrer'}).content,'no-referrer')
  const og=property=>one(metadata,{property:'og:'+property}).content
  assert.equal(og('type'),'website')
  assert.equal(og('locale'),meta.locale)
  assert.equal(og('title'),meta.title)
  assert.equal(og('description'),meta.social)
  const canonical=base+'/?lang='+lang
  assert.equal(one(links,{rel:'canonical'}).href,canonical)
  assert.equal(og('url'),canonical)
  for(const hreflang of ['ja','en','x-default']){
    const href=base+(hreflang==='x-default'?'/':'/?lang='+hreflang)
    assert.equal(one(links,{rel:'alternate',hreflang}).href,href)
  }
  assert.equal(one(links,{rel:'manifest'}).href,manifests[lang])
  one(links,{rel:'icon',href:'/mark.svg'})
  assert.equal(one(tags(html,'img'),{src:'/mark.svg'}).alt,meta.loading)
  const fallback=html.match(/<noscript>([\s\S]*?)<\/noscript>/i)?.[1]
  assert.ok(fallback?.includes(meta.description)&&fallback.includes(meta.fallback),lang)
  const apple=one(links,{rel:'apple-touch-icon'})
  assert.equal(apple.sizes,'180x180')
  assert.match(apple.href,/^\/icons\/[\w.-]+\.png$/)
  fictional(lang,[meta.title,meta.description,meta.social].join('\n'))
}

test('the source shell defaults to Japanese and contains no indexing ban',()=>{
  page(shell,'ja')
})

test('GET and HEAD expose language-specific canonical URLs without trip parameters on either HTML route',async()=>{
  const cases=[
    ['/','ja'],['/?lang=ja','ja'],['/?lang=en','en'],['/?lang=fr','ja'],
    ['/index.html','ja'],['/index.html?lang=EN','en'],
    ['/?line=TK&from=28&dir=1&mode=ride&lang=en','en'],
    ['/?line=FK&from=13&dir=1&service=rapid&mode=drive&lang=ja','ja'],
    ['/index.html?line=YS&from=0&dir=1&service=express&lang=en&mode=ride&score=99&photo=0','en']
  ]
  for(const [path,lang] of cases){
    const base=path.startsWith('/index.html')?'https://preview.example.invalid:8443':origin
    const response=await getAndHead(path,200,base)
    secure(response)
    assert.match(response.headers.get('content-type'),/^text\/html\b.*charset=utf-8/i)
    assert.match(response.headers.get('cache-control'),/no-cache/)
    assert.doesNotMatch(response.headers.get('x-robots-tag')??'',/\b(?:noindex|none)\b/i)
    page(await response.text(),lang,base)
  }
})

async function api(path,status){
  const response=await getAndHead(path,status)
  secure(response)
  assert.match(response.headers.get('x-robots-tag'),/\bnoindex\b/i)
  assert.match(response.headers.get('cache-control'),/no-store/)
  assert.match(response.headers.get('content-type'),/^application\/json\b/i)
  return response.json()
}
test('health, live data and an upstream failure send noindex and no-store',async t=>{
  assert.equal((await api('/api/health',200)).status,'ok')
  assert.deepEqual(await api('/api/live?lang=en',200),feed.read())
  t.mock.method(feed,'read',async()=>{throw Error('Private upstream detail')})
  assert.deepEqual(await api('/api/live',503),{error:'feed_unavailable'})
})

test('unknown API paths and disallowed methods also return noindex',async()=>{
  const missing=await getAndHead('/api/unknown',404)
  const post=await request('/api/live','POST')
  assert.equal(post.status,405)
  assert.equal(post.headers.get('allow'),'GET, HEAD')
  for(const response of [missing,post]){
    secure(response)
    assert.match(response.headers.get('x-robots-tag'),/\bnoindex\b/i)
    assert.match(response.headers.get('cache-control'),/no-store/)
  }
})

test('robots.txt keeps crawlers out of the API while allowing the game and its assets',async()=>{
  const response=await getAndHead('/robots.txt')
  const rules=(await response.text()).replace(/#.*$/gm,'')
  assert.match(rules,/^user-agent:\s*\*\s*$/im)
  assert.deepEqual([...rules.matchAll(/^disallow:[ \t]*(\S+)/gim)].map(m=>m[1]),['/api/'])
})

test('Japanese and English manifests install the same app and start at the map without a forced language',async()=>{
  const apps=[]
  for(const [lang,path] of Object.entries(manifests)){
    const response=await getAndHead(path)
    assert.match(response.headers.get('content-type'),/^application\/manifest\+json\b/i)
    const app=await response.json()
    assert.deepEqual(app,JSON.parse(text('public'+path)))
    assert.equal(pageMeta[lang].manifest,path)
    assert.equal(app.name,pageMeta[lang].title)
    assert.equal(app.short_name,pageMeta[lang].short)
    assert.equal(app.description,pageMeta[lang].description)
    assert.equal(app.lang.split('-')[0],lang)
    assert.equal(app.id,'/')
    assert.equal(app.scope,'/')
    assert.equal(app.start_url,'/')
    assert.equal(app.display,'standalone')
    assert.equal(app.theme_color,'#0c1017')
    assert.match(app.background_color,/^#[a-f0-9]{6}$/i)
    fictional(lang,[app.name,app.short_name,app.description].join('\n'))
    apps.push(app)
  }
  assert.notEqual(apps[0].name,apps[1].name)
  assert.notEqual(apps[0].description,apps[1].description)
  assert.deepEqual(apps[0].icons,apps[1].icons)
})

async function png(path,size){
  assert.match(path,/^\/icons\/[\w.-]+\.png$/)
  const response=await getAndHead(path)
  assert.match(response.headers.get('content-type'),/^image\/png\b/)
  const bytes=Buffer.from(await response.arrayBuffer())
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a',path)
  assert.equal(bytes.toString('ascii',12,16),'IHDR',path)
  assert.equal(bytes.readUInt32BE(16),size,path)
  assert.equal(bytes.readUInt32BE(20),size,path)
  assert.equal(bytes.toString('ascii',bytes.length-8,bytes.length-4),'IEND',path)
}
test('standard, maskable and Apple icon dimensions match the PNG files and the game mark is credited',async()=>{
  const {icons}=JSON.parse(text('public'+manifests.ja))
  for(const [size,purpose] of [[192,'any'],[512,'any'],[512,'maskable']]){
    const icon=icons.find(i=>i.sizes===size+'x'+size&&(i.purpose??'any').split(' ').includes(purpose))
    assert.ok(icon,purpose+' '+size)
    assert.equal(icon.type,'image/png')
    await png(icon.src,size)
  }
  const apple=one(tags(shell,'link'),{rel:'apple-touch-icon'})
  await png(apple.href,180)
  const rights=text('public/licenses/art.md')
  assert.match(rights,/public\/mark\.svg/)
  assert.match(rights,/public\/icons\//)
})

test('installation does not register or ship a service worker',()=>{
  const scripts=readdirSync(file('src'),{recursive:true}).filter(s=>/\.[cm]?[jt]s$/.test(s))
  for(const path of ['index.html',...scripts.map(s=>'src/'+s)]){
    assert.doesNotMatch(text(path),/\bserviceWorker(?:['"]\s*\])?\s*\??\.\s*register\s*\(/i,path)
  }
  const files=readdirSync(file('public'),{recursive:true})
  assert.deepEqual(files.filter(name=>/(^|[\\/])(sw|service-worker)\.[cm]?js$/i.test(name)),[])
})
