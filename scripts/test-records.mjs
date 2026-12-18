// Exercise completed stops on the real preview. No live feeds, real shares
// or existing browser profiles are used by this suite.
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {chromium} from 'playwright'
import {recordKey} from '../src/records.ts'

const base='http://127.0.0.1:'+Number(process.env.PORT||5287)
const browser=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:
  existsSync(chromium.executablePath())?{}:{channel:'chrome'})
const context=await browser.newContext({viewport:{width:320,height:568},hasTouch:true,isMobile:true,
  reducedMotion:'reduce',locale:'ja-JP',serviceWorkers:'block'})
const page=await context.newPage()
const errors=[],writes=[]
page.on('pageerror',e=>errors.push(e.message))
await page.route('**/*',route=>{
  const request=route.request(),url=new URL(request.url())
  if(url.origin!==base||request.method()!=='GET'){
    errors.push(request.method()+' '+url.origin)
    return route.abort()
  }
  if(url.pathname==='/api/live')return route.fulfill({json:{now:Date.now(),trains:[],estimates:[],lines:{},feeds:{}}})
  return route.continue()
})
await page.exposeFunction('recordWrite',key=>writes.push(key))
await page.addInitScript(k=>{
  if(!localStorage.getItem('ts:prefs:v1')){
    localStorage.setItem('ts:prefs:v1',JSON.stringify({mascon:'slider',powerKey:'down',assist:true,volume:.64,quality:'auto'}))
    localStorage.setItem('ts:language:v1','en')
  }
  const original=Storage.prototype.setItem
  Storage.prototype.setItem=function(key,value){
    if(key===k)void window.recordWrite(key)
    return original.call(this,key,value)
  }
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>window.copy=text}})
  Object.defineProperty(navigator,'share',{value:async data=>window.shared=data})
},recordKey)
const at=s=>page.locator(s).first(),tap=s=>at(s).tap({timeout:12000}),key=k=>page.keyboard.press(k)
const shown=(s,timeout=30000)=>at(s).waitFor({timeout})
const raw=()=>page.evaluate(k=>localStorage.getItem(k),recordKey)
const stored=async()=>JSON.parse(await raw())
const preferences=()=>page.evaluate(()=>[localStorage.getItem('ts:prefs:v1'),localStorage.getItem('ts:language:v1')])
const param=k=>new URL(page.url()).searchParams.get(k)
const records=()=>tap('#topbar [data-do=records]')
const menu=()=>tap('#pause-layer [data-do=records]')
const lines=()=>tap('#choose-line')
const ready=async()=>{
  await shown('#view',90000)
  await at('#loading').waitFor({state:'hidden',timeout:120000})
}
const screen=async id=>{
  if(!process.env.VERIFY_DIR)return
  const dir=join(process.env.VERIFY_DIR,'screenshots')
  await mkdir(dir,{recursive:true})
  await page.screenshot({path:join(dir,'records-'+id+'.png')})
}
const content=()=>at('#record-view').innerText()
const fit=async selector=>{
  const failures=await page.locator(selector).evaluateAll(buttons=>buttons.filter(b=>{
    const r=b.getBoundingClientRect()
    return r.width>0&&(r.left<-.1||r.right>innerWidth+.1||r.top<-.1||r.bottom>innerHeight+.1||
      !b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)))
  }).map(b=>b.outerHTML.slice(0,120)))
  assert.deepEqual(failures,[])
}
const noOverflow=async()=>{
  assert.ok(await page.evaluate(()=>['#dialog-content','#record-view'].every(s=>{
    const el=document.querySelector(s)
    return el.scrollWidth<=el.clientWidth+1
  })))
  assert.doesNotMatch(await content(),/東京メトロ|都営|丸ノ内線|日比谷線|Tokyo Metro|Toei|Marunouchi Line|Hibiya Line|THライナー/i)
}
const sizes=[[320,480],[320,568],[375,667],[390,844],[500,320],[568,320],[844,390],[1366,812]]
const resize=async([width,height])=>{await page.setViewportSize({width,height});await page.evaluate(()=>document.fonts.ready)}

try{
  await page.goto(base+'/?lang=ja&line=AK&from=7&dir=1&mode=drive&score=100&records=1',{waitUntil:'domcontentloaded'})
  await ready()
  assert.equal(await raw(),null)
  const saved=await preferences()
  assert.equal(saved[1],'en')
  await key('KeyG');await records()
  assert.match(await content(),/最初の駅/)
  await key('Escape');await key('KeyG')
  assert.deepEqual(writes,[])
  await key('KeyT');await key('KeyT');await key('Space')
  assert.ok(await at('#modal').isHidden(),'Space must close the doors after returning from records')
  assert.ok(await at('#hub').isHidden())
  await shown('#mascon[aria-disabled=false]')
  for(let n=0;n<5;n++)await key('ArrowDown')
  await shown('#leg-score .new-best',90000);await key('KeyT')
  await fit('#leg-score button,#door,#assist,#horn')
  await screen('arrival')
  // On a notched phone the result must stay clear of the lever and door controls.
  const cdp=await context.newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{top:44,bottom:34}})
  await fit('#leg-score button,#door,#assist,#horn,#mode-swap')
  assert.ok(await at('#leg-score').evaluate(b=>{
    const r=b.getBoundingClientRect()
    return ['.mascon-panel','.console'].every(s=>{
      const other=document.querySelector(s).getBoundingClientRect()
      return r.right<=other.left||r.bottom<=other.top
    })
  }))
  await screen('safe-arrival')
  await key('KeyP')
  await shown('#pause-layer .new-best')
  await fit('#pause-layer button')
  await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{}})
  await cdp.detach()
  const first=await raw()
  const item=JSON.parse(first).recent[0]
  assert.deepEqual([item.code,item.from,item.to,item.automatic,item.assisted,item.corrected],['M',7,8,false,true,false])
  assert.ok(item.metres>250&&item.metres<600&&item.score>90)
  assert.deepEqual(await preferences(),saved)
  for(const size of sizes){
    await resize(size);await fit('#pause-layer button')
  }
  await resize([320,568]);await menu()
  assert.match(await content(),/新宿 → 新宿三丁目/)
  assert.match(await content(),/補助あり/)
  await screen('first-stop')
  await key('Escape')
  await tap('[data-act=copy-trip]')
  assert.ok(await page.evaluate(()=>window.copy.includes('ブレーキ補助あり')&&window.copy.endsWith(location.href)))
  assert.equal(writes.length,1)
  // Reload before opening the doors or finishing the run.
  await page.reload({waitUntil:'domcontentloaded'});await ready()
  assert.equal(await raw(),first)
  await key('KeyG');await tap('[data-lang=en]')
  for(const size of sizes){
    await resize(size);await fit('#topbar button')
  }
  await resize([390,844]);await lines()
  assert.equal(await page.locator('#modal [data-line]').count(),14)
  assert.match(await at('#modal [data-line=M] .line-progress').innerText(),/Covered 1\/24.*Driven 1/)
  await screen('lines')
  await tap('#modal [data-do=records]')
  for(const size of sizes){
    await resize(size);await noOverflow()
    await fit('.record-tabs button')
  }
  await resize([390,844])
  await tap('[data-record-line=M]')
  assert.match(await content(),/Shinjuku → Shinjuku-sanchome/i)
  assert.equal(await page.locator('.record-edge b.driven').count(),1)
  assert.equal(await page.locator('.record-marks button').count(),2)
  await screen('section')
  await tap('.record-call')
  assert.equal(param('line'),'AK');assert.equal(param('from'),'7');assert.equal(param('mode'),null)
  await key('KeyG');await key('KeyP');await menu()
  await tap('[data-record-select="G,8,1,local"]')
  assert.equal(param('line'),'AY');assert.equal(param('mode'),null)
  await shown('#continue');await records()
  await tap('[data-record-page=recent]');await tap('.recent-entry')
  assert.equal(param('line'),'AK');assert.equal(param('from'),'7')
  assert.equal(await raw(),first)
  console.log('First stop saved before door opening, reload, best, line list, language and section selection passed.')

  // This reserved service skips Naka-okachimachi and terminates at Ueno.
  await page.goto(base+'/?line=EB&from=15&dir=1&service=reserved&mode=ride&lang=en',{waitUntil:'domcontentloaded'})
  await ready();assert.equal(await raw(),first)
  await key('KeyT');await key('KeyT')
  await shown('[data-act=turn]',110000)
  const second=await raw()
  assert.equal(writes.length,2)
  assert.deepEqual((await stored()).recent.map(v=>[v.code,v.automatic,v.service]),[['H',true,'reserved'],['M',false,'local']])
  assert.equal(await page.locator('#pause-layer .new-best').count(),0)
  await menu();await tap('[data-record-line=H]')
  assert.equal(await page.locator('.record-edge b.ridden').count(),2)
  assert.equal(await page.locator('.record-marks button').count(),0)
  await tap('.record-call')
  assert.equal(param('from'),'15');assert.equal(param('dir'),'1')
  assert.equal(param('service'),'reserved');assert.equal(param('mode'),null)
  await tap('#continue');await shown('[data-act=turn]');await menu()
  await tap('[data-record-page=recent]');await screen('history')
  assert.equal(await page.locator('.recent-entry').count(),2)
  assert.equal(await page.locator('.recent-entry').first().locator('.record-score').count(),0)
  const keep=await preferences()
  await tap('[data-record-clear]');await tap('[data-record-cancel]')
  assert.equal(await raw(),second)
  await tap('[data-record-clear]');await screen('confirm')
  await tap('[data-record-erase]')
  assert.equal(await raw(),null)
  assert.match(await content(),/Trip records cleared/)
  assert.deepEqual(await preferences(),keep)
  await key('Escape');await tap('[data-act=exit]')
  await page.reload({waitUntil:'domcontentloaded'});await records()
  assert.match(await content(),/Your first arrival/)
  assert.equal(await raw(),null)
  assert.deepEqual(await preferences(),keep)
  assert.deepEqual(writes,[recordKey,recordKey])
  assert.deepEqual(errors,[])
  console.log('Express coverage, automatic exclusions, terminus, cancel, clear and preferences passed.')
}finally{await browser.close()}
