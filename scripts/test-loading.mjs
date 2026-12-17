// Exercise the built game over the local preview. All API responses are local.
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {chromium} from 'playwright'
const base='http://127.0.0.1:'+Number(process.env.PORT||5287)
const browser=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:
  existsSync(chromium.executablePath())?{}:{channel:'chrome'})

async function check(reduce){
  const page=await browser.newPage({hasTouch:true,isMobile:true,viewport:{width:390,height:844},
    locale:'ja-JP',reducedMotion:reduce?'reduce':'no-preference',serviceWorkers:'block'})
  const errors=[],requests=[]
  const at=s=>page.locator(s).first(),tap=s=>at(s).tap(),go=id=>tap('[data-do="'+id+'"]:visible')
  const key=k=>page.keyboard.press(k)
  const visible=(s,timeout=30000)=>at(s).waitFor({timeout})
  const light=k=>'[data-pref=light][data-val="'+k+'"]'
  const choice=k=>visible(light(k)+'[aria-pressed=true]')
  const delay=path=>{
    const gate=Promise.withResolvers(),started=page.waitForRequest(base+path)
    pending.set(path,()=>gate.promise)
    return {open:gate.resolve,started}
  }
  const pending=new Map()
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',async route=>{
    const u=new URL(route.request().url()),path=u.pathname
    if(u.origin!==base)return route.abort()
    requests.push(path)
    if(path==='/api/live')return route.fulfill({json:{now:Date.now(),trains:[],estimates:[],lines:{},feeds:{toeiTrains:{state:'ok'}}}})
    const handler=pending.get(path)
    if(handler){
      pending.delete(path)
      if(await handler()==='fail')return route.fulfill({status:503,body:''})
    }
    return route.continue()
  })
  await page.addInitScript(()=>localStorage.setItem('ts:prefs:v1',JSON.stringify({light:'day',volume:.74,muted:false})))
  await page.goto(base+'/?lang='+(reduce?'ja':'en'),{waitUntil:'domcontentloaded'})
  await at('#online.live').waitFor({state:'attached'})
  await visible('#card')
  for(const path of ['/api/live','/data/rail.json'])assert.equal(requests.filter(s=>s===path).length,1)
  if(reduce){
    const abort=delay('/data/courses.json')
    await go('drive');await abort.started
    await go('cancel-load');abort.open()
    await visible('#card')
    pending.set('/data/courses.json',()=> 'fail')
    await go('drive');await visible('#retry-trip')
    assert.equal(await at('#loading').isVisible(),false)
    const pause=delay('/art/posters.png')
    await tap('#retry-trip');await pause.started
    await visible('#view')
    await key('Escape');pause.open()
    await visible('#card')
    assert.equal(await at('#view').count(),0)
  }else{
    await go('search');await at('#query').fill('南砂町');await tap('[data-stop="T,14"]')
  }
  await page.evaluate(()=>{
    const el=document.querySelector('#loading'),meter=el.querySelector('[role=progressbar]'),bar=meter.querySelector('i')
    const record=window.loadTrace={values:[],frames:[],complete:false}
    const value=()=>Number(meter.getAttribute('aria-valuenow'))
    new MutationObserver(()=>{
      if(!el.hidden)record.values.push(value())
      else if(record.values.length)record.complete=true
    }).observe(el,{attributes:true,childList:true,subtree:true})
    const observe=()=>{
      if(record.complete)return
      if(!el.hidden){
        const a=meter.getBoundingClientRect(),b=bar.getBoundingClientRect()
        record.frames.push([value(),b.x-a.x,b.width/a.width*100,getComputedStyle(bar).animationName])
      }
      requestAnimationFrame(observe)
    }
    observe()
  })
  const audio=reduce?delay('/audio/field.wav'):undefined
  await go(reduce?'drive':'ride')
  if(audio){
    await audio.started
    await visible('#load-meter[aria-valuenow="89"]',90000)
    assert.match(await at('#loading-message').innerText(),/音声/)
    assert.ok(await at('#game').evaluate(e=>e.inert))
    audio.open()
  }
  await at('#loading').waitFor({state:'hidden',timeout:90000})
  await visible('#view')
  const {values,frames,complete}=await page.evaluate(()=>window.loadTrace)
  assert.ok(complete)
  for(const data of [values,frames.map(x=>x[0])]){
    assert.equal(data[0],0)
    assert.equal(data.at(-1),100)
    assert.ok(data.every((x,i)=>x>=0&&x<=100&&(!i||x>=data[i-1])))
  }
  for(const [i,[n,x,w,animation]] of frames.entries()){
    assert.equal(animation,'none')
    assert.ok(Math.abs(x)<.05&&w>=0&&w<=100.05&&(!i||w+.05>=frames[i-1][2]))
    if(reduce||n===100)assert.ok(Math.abs(n-w)<.05)
  }
  const mapSize=()=>page.evaluate(()=>['#base-map','#markers'].map(s=>document.querySelector(s).width))
  assert.deepEqual(await mapSize(),[0,0])
  // Sample inside the key event, before a later frame can hide a blank map.
  await page.evaluate(()=>window.addEventListener('keydown',()=>{
    window.mapReady=['#base-map','#markers'].every(s=>{
      const c=document.querySelector(s)
      if(!c.width||!c.height)return false
      const pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data
      return pixels.some((v,i)=>i%4===0&&v>145)
    })
  },{once:true}))
  await key('KeyG');await visible('#continue')
  assert.ok(await page.evaluate(()=>window.mapReady))
  await key('KeyG');await visible('#view')
  assert.deepEqual(await mapSize(),[0,0])
  const dusk='/materials/qwantani_dusk_1_puresky.hdr'
  assert.ok(!requests.includes(dusk))
  assert.equal(requests.some(x=>x.includes('kloofendal')), !reduce)
  assert.equal(requests.includes('/art/facades.png'), !reduce)
  await key('KeyP')
  if(!reduce){
    await tap('[data-act=settings]')
    pending.set(dusk,()=> 'fail')
    await tap(light('dusk'))
    await visible('#light-state:has-text("try again")');await choice('day')
    const sky=delay(dusk)
    await tap(light('dusk'));await sky.started
    await visible('[aria-busy=true] '+light('dusk'))
    await tap(light('day'));sky.open()
    await page.waitForLoadState('networkidle')
    await choice('day')
    await tap(light('night'));await choice('night')
    await tap(light('dusk'));await choice('dusk')
    assert.equal(requests.filter(x=>x===dusk).length,2)
    await key('Escape')
  }
  await tap('[data-act=exit]')
  await visible('#card')
  assert.deepEqual(errors,[])
  console.log(reduce?'JA reduced motion, cancel, retry and late audio':'EN normal motion, lighting error, retry and concurrent selection',
    'passed, visible progress:',[...new Set(frames.map(f=>f[0]))].join(','))
  await page.close()
}
try{await check(true);await check(false)}finally{await browser.close()}
