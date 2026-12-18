// Run against the local Worker preview. Pass --webkit for WebKit with
// Playwright's WebKit browser installed. No external data or OS install.
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {chromium,webkit} from 'playwright'
import {pageLinks,pageMeta} from '../src/page-meta.ts'

const base='http://127.0.0.1:'+Number(process.env.PORT||5287)
const wk=process.argv.includes('--webkit')
const browser=await (wk?webkit.launch():chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:
  existsSync(chromium.executablePath())?{}:{channel:'chrome'}))
const faults=[]
const phone=[390,844,59,0,34,0]
const landscape=[844,390,0,59,21,59]
const compact=[568,320,0,44,21,44]
const sizes=[phone,[320,568,44,0,34,0],[375,812,44,0,34,0],compact,[812,375,0,44,21,44],landscape,[852,393,0,0,21,59]]

async function setup(mode){
  const mobile=mode!=='browser'
  const ctx=await browser.newContext({locale:'ja-JP',isMobile:mobile,hasTouch:mobile,serviceWorkers:'block',
    viewport:mobile?{width:390,height:844}:{width:1366,height:812},reducedMotion:mobile?'reduce':'no-preference'})
  await ctx.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin!==base)return route.abort()
    if(url.pathname==='/api/live')return route.fulfill({json:{now:Date.now(),lines:{},trains:[],estimates:[],feeds:{}}})
    return route.continue()
  })
  await ctx.addInitScript(mode=>{
    if(mode==='ios')Object.defineProperty(navigator,'standalone',{value:true})
    if(mode==='standalone'){
      const match=window.matchMedia.bind(window)
      window.matchMedia=query=>match(query.includes('display-mode: standalone')?'all':query)
    }
    if(mode==='unsupported'){
      Object.defineProperty(document,'fullscreenEnabled',{value:false})
      Object.defineProperty(Element.prototype,'requestFullscreen',{value:undefined})
    }
    // Treat an attempted request in installed mode as a failure, even if
    // the browser would reject it and the UI catches that error.
    window.fullscreenAttempts=0
    if(mode==='ios'||mode==='standalone'){
      Object.defineProperty(document,'fullscreenEnabled',{value:true})
      Object.defineProperty(Element.prototype,'requestFullscreen',{value:async()=>{window.fullscreenAttempts++}})
    }
  },mode)
  const p=await ctx.newPage()
  p.on('pageerror',err=>faults.push(err.message))
  p.setDefaultTimeout(17000)
  const at=s=>p.locator(s).first(),hit=s=>mobile?at(s).tap():at(s).click()
  const key=code=>p.keyboard.press(code)
  const shot=async id=>{
    if(!process.env.VERIFY_DIR)return
    const out=join(process.env.VERIFY_DIR,'screenshots')
    await mkdir(out,{recursive:true})
    await p.screenshot({path:join(out,'pwa-'+(wk?'webkit-':'chrome-')+id+'.png'),scale:'css'})
  }
  return {ctx,p,at,hit,key,shot}
}
async function metadata(p,lang){
  const meta=pageMeta[lang],links=pageLinks(base,lang)
  assert.equal(await p.title(),meta.title)
  const read=selector=>p.locator(selector).getAttribute('content')
  assert.equal(await p.locator('html').getAttribute('lang'),lang)
  for(const [key,value] of Object.entries({title:meta.title,description:meta.social,locale:meta.locale,url:links.canonical})){
    assert.equal(await read('meta[property="og:'+key+'"]'),value)
  }
  assert.equal(await read('meta[name=description]'),meta.description)
  assert.equal(await read('meta[name=apple-mobile-web-app-title]'),meta.short)
  assert.equal(await p.locator('link[rel=canonical]').getAttribute('href'),links.canonical)
  assert.equal(await p.locator('link[rel=manifest]').getAttribute('href'),meta.manifest)
  for(const [key,href] of Object.entries(links.alternate)){
    assert.equal(await p.locator('link[rel=alternate][hreflang="'+key+'"]').getAttribute('href'),href)
  }
}

async function assets(){
  const {ctx,p,at,hit,key}=await setup('browser')
  const get=async(path,type)=>{
    const res=await ctx.request.get(base+path)
    assert.equal(res.status(),200,path)
    assert.equal(res.headers()['content-type'].split(';')[0],type,path)
    return res
  }
  await get('/robots.txt','text/plain')
  for(const lang of ['ja','en']){
    const res=await get(pageMeta[lang].manifest,'application/manifest+json')
    const manifest=await res.json()
    for(const icon of manifest.icons)await get(icon.src,'image/png')
  }
  await get('/icons/apple-touch-icon.png','image/png')
  const url=base+'/?line=FK&from=13&dir=1&service=rapid&lang=en'
  const html=await p.goto(url,{waitUntil:'domcontentloaded'})
  assert.doesNotMatch(html.headers()['x-robots-tag']??'',/noindex/i)
  const body=await html.text()
  assert.ok(body.includes('rel="canonical" href="'+base+'/?lang=en"'))
  await at('#card').waitFor()
  await metadata(p,'en')
  if(!wk){
    const cdp=await ctx.newCDPSession(p)
    const {manifest,errors,url}=await cdp.send('Page.getAppManifest')
    assert.deepEqual(errors,[])
    assert.equal(url,base+pageMeta.en.manifest)
    assert.match(manifest.display,/^k?standalone$/i)
    await cdp.detach()
  }
  await hit('[data-lang=ja]')
  await metadata(p,'ja')
  assert.equal(new URL(p.url()).searchParams.get('service'),'rapid')
  if(await p.evaluate(()=>document.fullscreenEnabled&&typeof document.documentElement.requestFullscreen==='function')){
    await hit('#topbar [data-do=full]')
    await p.waitForFunction(()=>!!document.fullscreenElement)
    await key('KeyF')
    await p.waitForFunction(()=>!document.fullscreenElement)
  }
  await ctx.close()
}

async function disabled(mode){
  const {ctx,p,at,hit,key}=await setup(mode)
  await p.goto(base+'/?lang=ja',{waitUntil:'domcontentloaded'})
  await at('#card').waitFor()
  assert.ok(await at('#topbar [data-do=full]').isHidden())
  await key('KeyF')
  assert.ok(await at('#toast').isHidden())
  await hit('#topbar [data-do=settings]')
  await hit('#modal [data-do=help]')
  await at('#install-guide').waitFor()
  assert.ok(await at('#fullscreen-key').isHidden())
  assert.match(await at('#install-guide').innerText(),mode==='unsupported'?/ホーム画面に追加/:/アドレスバーのない/)
  assert.equal(await p.evaluate(()=>window.fullscreenAttempts),0)
  await ctx.close()
}

async function standalone(){
  const {ctx,p,at,hit,key,shot}=await setup(wk?'ios':'standalone')
  const cdp=wk?null:await ctx.newCDPSession(p)
  let size
  const orient=async dimensions=>{
    size=dimensions
    const [width,height,top,right,bottom,left]=size
    await p.setViewportSize({width,height})
    const insets={top,right,bottom,left}
    if(cdp)await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets})
    else await p.evaluate(values=>{
      for(const [edge,n] of Object.entries(values))document.documentElement.style.setProperty('--safe-'+edge,n+'px')
    },insets)
    await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  }
  const inspect=async(screen,targets,panels,groups=[])=>{
    const problems=await p.evaluate(({size,targets,panels,groups})=>{
      const [width,height,top,right,bottom,left]=size,fail=[]
      const name=el=>el.id||el.dataset.do||el.dataset.act||el.className
      const rect=el=>el.getBoundingClientRect()
      const visible=s=>[...document.querySelectorAll(s)].filter(b=>rect(b).width&&rect(b).height)
      for(const el of visible(targets+','+panels)){
        const r=rect(el)
        if(r.left<left-.5||r.right>width-right+.5||r.top<top-.5||r.bottom>height-bottom+.5)
          fail.push(['outside',name(el),r.left,r.right,r.top,r.bottom])
        if(el.matches(targets)&&!el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))fail.push(['covered',name(el)])
      }
      for(const selector of groups){
        const nodes=visible(selector)
        nodes.forEach((a,i)=>{
          for(const b of nodes.slice(i+1)){
            const r=rect(a),s=rect(b)
            if(Math.min(r.right,s.right)-Math.max(r.left,s.left)>1&&Math.min(r.bottom,s.bottom)-Math.max(r.top,s.top)>1)
              fail.push(['overlap',name(a),name(b)])
          }
        })
      }
      return fail
    },{size,targets,panels,groups})
    assert.deepEqual(problems,[],screen+' '+size.join('/')+' '+JSON.stringify(problems))
  }
  const sweep=async (stage,targets,panels,groups)=>{
    for(const s of sizes){
      await orient(s)
      if(s===phone||s===landscape||s===compact)await shot(stage+'-'+s[0])
      await inspect(stage,targets,panels,groups)
    }
    await orient(phone)
  }
  const dialog=['#modal .dialog-head button','#modal,#dialog-content']
  const map=['#topbar button,#search,#map-flags>button,#card button,#map-zoom button,#railbar .line-menu',
    '#topbar,#card,#railbar,#map-zoom,#map-footer,#geography',
    ['#search,#map-flags,#map-zoom,#card,#railbar,#map-footer','#topbar button']]
  const controls=['.game-top button,.drive-bottom button,#mascon',
    '.game-top,.trip-context,.speedo,.console,.mascon-panel,.views,#state-pill',
    ['.trip-context,.right-tools,.speedo,.console,.mascon-panel,.views','#door,.grid-n button,#mode-swap']]
  await p.goto(base+'/?line=TK&from=28&dir=1&service=local&lang=en',{waitUntil:'domcontentloaded'})
  await at('#card').waitFor()
  await p.evaluate(()=>document.fonts.ready)
  await metadata(p,'en')
  assert.ok(await at('#topbar [data-do=full]').isHidden())
  await sweep('map',...map)
  await orient(landscape)
  await hit('[data-do=collapse]');await hit('#expand')
  await hit('#topbar [data-do=records]')
  await sweep('records',...dialog)
  await key('Escape')
  // Hold only the local track response until the loading UI has been checked.
  const gate=Promise.withResolvers()
  await p.route(base+'/data/courses.json',async route=>{await gate.promise;await route.continue()},{times:1})
  try{
    await hit('[data-do=drive]')
    await at('#loading').waitFor()
    await sweep('loading','[data-do=cancel-load]','.loader,#load-meter')
  }finally{gate.resolve()}
  await at('#view').waitFor({timeout:60000})
  await at('#loading').waitFor({state:'hidden',timeout:120000})
  await at('#toast').waitFor({state:'hidden'})
  await sweep('drive',...controls)
  await key('KeyP')
  await at('#pause-layer').waitFor()
  assert.ok(await at('[data-act=full]').isHidden())
  await sweep('pause','#pause-layer button','.menu-board')
  await hit('#pause-layer [data-do=records]')
  await sweep('pause-records',...dialog)
  await key('Escape')
  await hit('[data-act=help]')
  assert.match(await at('#install-guide').innerText(),/without an address bar/)
  assert.ok(await at('#fullscreen-key').isHidden())
  await key('Escape');await key('KeyP');await key('KeyG')
  await hit('[data-lang=ja]')
  await metadata(p,'ja')
  await sweep('chart',...map)
  await key('KeyG');await key('KeyF')
  assert.equal(await p.evaluate(()=>window.fullscreenAttempts),0)
  assert.equal(new URL(p.url()).searchParams.get('from'),'28')
  await key('KeyC')
  await sweep('ride',...controls)
  await key('KeyC');await orient(landscape)
  await hit('#door');await at('#mascon[aria-disabled=false]').waitFor()
  await hit('[data-notch="4"]')
  assert.equal(await at('#notch').innerText(),'P4')
  await p.waitForFunction(()=>Number(document.querySelector('#kmh').textContent)>2)
  await shot('moving')
  await ctx.close()
}
try{
  await assets()
  await disabled('unsupported')
  await disabled('ios')
  await disabled('standalone')
  await standalone()
  assert.deepEqual(faults,[])
  console.log((wk?'WebKit':'Chromium')+' passed manifests, localization, fullscreen controls and '+sizes.length+' safe-area layouts.')
}finally{await browser.close()}
