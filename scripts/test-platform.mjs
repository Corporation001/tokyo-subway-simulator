// Browser exercise of real trains, controls and station changes on the local Worker.
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {chromium,webkit} from 'playwright'

const wk=process.argv.includes('--webkit')
const browser=await (wk?webkit.launch():chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:
  existsSync(chromium.executablePath())?{}:{channel:'chrome'}))
const base='http://127.0.0.1:'+Number(process.env.PORT||5287)
const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,hasTouch:true,
  isMobile:true,reducedMotion:'reduce',locale:'ja-JP',timezoneId:'Asia/Tokyo',serviceWorkers:'block'})
const p=await context.newPage()
p.setDefaultTimeout(24000)
const faults=[]
p.on('pageerror',e=>faults.push(e.message))
await p.route('**/*',r=>{
  const url=new URL(r.request().url())
  if(url.origin!==base){faults.push('offsite request');return r.abort()}
  if(url.pathname==='/api/live')return r.fulfill({json:{now:Date.now(),lines:{},trains:[],estimates:[],feeds:{}}})
  return r.continue()
})
await p.addInitScript(()=>{
  Object.defineProperty(navigator,'standalone',{value:true})
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>window.copied=text}})
  window.contextLoss=0
  document.addEventListener('webglcontextlost',()=>window.contextLoss++,true)
})
const cdp=wk?undefined:await context.newCDPSession(p)
const phone=[390,844,59,0,34,0],small=[320,568,44,0,34,0],wide=[844,390,0,59,21,59],short=[568,320,0,44,21,44]
const sizes=[small,phone,short,wide,[375,812,44,0,34,0],[1024,768,24,0,20,0]]
const at=s=>p.locator(s).first(),tap=s=>at(s).tap(),key=k=>p.keyboard.press(k)
const act=a=>tap('[data-act='+a+']:visible')
const show=(s,timeout=30000)=>at(s).waitFor({timeout})
const param=k=>new URL(p.url()).searchParams.get(k)
const records=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('ts:records:v1'))?.recent??[])
const phase=value=>show('#platform[data-phase='+value+']',45000)
async function shot(label){
  if(!process.env.VERIFY_DIR)return
  const folder=join(process.env.VERIFY_DIR,'screenshots')
  await mkdir(folder,{recursive:true})
  await p.screenshot({path:join(folder,'platform-'+(wk?'webkit-':'chrome-')+label+'.png'),scale:'css'})
}
async function size(v){
  const [width,height,top,right,bottom,left]=v
  await p.setViewportSize({width,height})
  const insets={top,right,bottom,left}
  if(cdp)await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets})
  else await p.evaluate(v=>{
    for(const [edge,n] of Object.entries(v))document.documentElement.style.setProperty('--safe-'+edge,n+'px')
  },insets)
  await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
}
async function fit(v,selector,groups=[]){
  await size(v)
  const bad=await p.evaluate(({v,selector,groups})=>{
    const [width,height,top,right,bottom,left]=v
    const failures=[]
    const nodes=s=>[...document.querySelectorAll(s)].filter(e=>e.offsetWidth&&e.offsetHeight)
    const rect=e=>e.getBoundingClientRect()
    for(const e of nodes(selector)){
      const r=rect(e),id=e.id||e.dataset.act||e.className
      if(r.left<left-.5||r.right>width-right+.5||r.top<top-.5||r.bottom>height-bottom+.5)failures.push([id,'outside'])
      if(e.matches('button,#walk-pad')&&!e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))failures.push([id,'covered'])
      if(e.matches('button')&&e.scrollWidth>e.clientWidth+1)failures.push([id,'overflow'])
    }
    for(const s of groups){
      const items=nodes(s)
      for(const [i,a] of items.entries())for(const b of items.slice(i+1)){
        const r=rect(a),t=rect(b)
        if(Math.min(r.right,t.right)-Math.max(r.left,t.left)>1&&Math.min(r.bottom,t.bottom)-Math.max(r.top,t.top)>1)
          failures.push(['collision',a.id||a.className,b.id||b.className])
      }
    }
    return failures
  },{v,selector,groups})
  assert.deepEqual(bad,[],v.join('/')+' '+JSON.stringify(bad))
}
async function platformFit(v){
  assert.ok(await at('#walk-pad').isVisible(),'a touch platform needs a movement pad')
  await fit(v,'#platform button,#walk-pad,.platform-top,.platform-board',
    ['#walk-pad,.platform-top,.platform-board','.platform-tools,.platform-caption,.platform-station,.platform-look'])
}
async function ready(mode){
  await show('#game[data-mode='+mode+'] #view',95000)
  await at('#loading').waitFor({state:'hidden',timeout:140000})
  if(wk)await at('#toast').waitFor({state:'hidden'})
  assert.equal(param('mode'),mode)
  assert.equal(await p.evaluate(()=>window.contextLoss),0)
}
async function start(query,mode){
  await p.goto(base+'/?'+query,{waitUntil:'domcontentloaded',timeout:90000})
  if(mode)await ready(mode)
  else await show('#card')
}
async function linkTo(code,start,dir){
  await act('line')
  await tap('[data-connection="'+code+'-'+start+'-'+dir+'"]')
  await ready('platform')
  assert.equal(param('from'),String(start));assert.equal(param('dir'),String(dir))
}
async function skipToDoors(){
  if(await at('#platform[data-phase=waiting]').count())await key('KeyN')
  if(await at('#platform[data-phase=approach][data-through=false]').count())await key('KeyN')
  await phase('open')
}
async function stepOut(){
  const s=await at('#state-pill span').textContent()
  const right=/右|right/.test(s)
  if(cdp){
    const box=await at('#walk-pad').boundingBox()
    const x=box.x+box.width/2,y=box.y+box.height/2
    const input=(type,touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints})
    await input('touchStart',[{x,y,id:1}])
    try{
      await input('touchMove',[{x:x+(right?1:-1)*box.width*.4,y,id:1}])
      await show('#platform',5500)
    }finally{await input('touchEnd',[])}
  }else{
    // WebKit does not expose CDP. Drive the same pointer capture via the pad.
    const box=await at('#walk-pad').boundingBox()
    const x=box.x+box.width/2,y=box.y+box.height/2
    await p.mouse.move(x,y);await p.mouse.down()
    try{
      await p.mouse.move(x+(right?1:-1)*box.width*.4,y,{steps:5})
      await show('#platform',5500)
    }finally{await p.mouse.up()}
  }
  await ready('platform')
}
try{
  await start('line=FK&from=14&dir=1&lang=ja&mode=platform','platform')
  await size(wide)
  await phase('passing')
  assert.equal(await at('#platform').getAttribute('data-service'),'rapid')
  assert.match(await at('#platform-phase').innerText(),/通過/)
  assert.ok(await at('[data-act=board]').isHidden())
  await key('KeyE');await key('KeyC');await shot('rapid')
  assert.equal(param('mode'),'platform')
  assert.deepEqual(await records(),[])
  await key('KeyT');await key('KeyT');await phase('leaving');await key('KeyT')
  await act('skip');await skipToDoors()
  assert.match(await at('#platform-type').innerText(),/各駅停車/)
  for(const v of sizes)await platformFit(v)
  await size(phone);await shot('board')
  const time=await at('#platform-clock').textContent()
  await act('board');await ready('ride')
  assert.ok(await at('#walk-pad').isVisible(),'a standing passenger needs a movement pad')
  const value=t=>t.split(':').reduce((n,s)=>n*60+Number(s),0)
  assert.ok((value(await at('#watch').textContent())-value(time)+86400)%86400<4,'Carry simulated time through boarding')
  await fit(small,'#walk-pad,#alight,#in-car button,.game-top,.views,.console,.speedo',
    ['#walk-pad,.speedo,.console,.views,.right-tools,.trip-context'])
  await size(wide)
  await stepOut()
  await shot('alighted')
  await key('KeyG');await tap('[data-lang=en]');await key('KeyG')
  assert.equal(param('lang'),'en')
  assert.ok(await at('#platform').isVisible())
  assert.match(await at('.platform-station').innerText(),/Minami-sunamachi/)
  await act('cross')
  assert.equal(param('dir'),'-1')
  assert.equal(await at('#platform').getAttribute('data-track'),'opposite')
  await key('KeyP')
  for(const v of sizes)await fit(v,'#pause-layer button,.menu-board')
  await act('copy-trip')
  assert.ok((await p.evaluate(()=>window.copied)).endsWith('lang=en&mode=platform'))
  await key('KeyP');await key('KeyX');await key('KeyN')
  await phase('passing');await key('KeyT');await key('KeyT');await phase('leaving');await key('KeyT')
  assert.deepEqual(await records(),[])
  await key('KeyN');await skipToDoors()
  await act('takeover');await ready('drive')
  await tap('#alight');await ready('platform')
  await key('KeyT');await key('KeyT');await phase('leaving')
  await shot('leaving')
  assert.deepEqual(await records(),[])
  console.log('Skipped stop, passenger boarding, walk through an open door, language, island, sharing, drive and departure passed.')

  await size(phone)
  await start('line=AY&from=8&dir=1&lang=ja')
  await tap('[data-do=link-options]');await tap('[data-link-mode=platform]')
  assert.ok((await at('.share-text').inputValue()).endsWith('lang=ja&mode=platform'))
  await key('Escape');await tap('[data-do=platform]');await ready('platform')
  await p.evaluate(()=>window.keptView=document.querySelector('#view'))
  await key('KeyL')
  for(const v of sizes)await fit(v,'.platform-routes,.platform-routes header button,.platform-routes>.btn')
  await size(small);await shot('ginza-transfer')
  await tap('[data-connection="M-15-1"]');await ready('platform')
  assert.equal(param('line'),'AK')
  await act('line');await tap('[data-connection="H-8--1"]');await ready('platform')
  assert.ok(await p.evaluate(()=>window.keptView===document.querySelector('#view')))
  await linkTo('G',8,-1)
  assert.equal(param('line'),'AY')
  await start('line=EB&from=4&dir=1&mode=platform&lang=en','platform')
  await linkTo('H',4,-1)
  await start('line=YS&from=2&dir=1&mode=platform&lang=en','platform')
  await linkTo('S',2,-1)
  await start('line=HN&from=3&dir=-1&mode=platform&lang=ja','platform')
  await linkTo('M',5,1);assert.equal(param('line'),'AK')
  await start('line=TK&from=0&dir=1&mode=platform&lang=ja','platform')
  await linkTo('E',28,1);await linkTo('E',0,1)
  assert.deepEqual(await records(),[])
  console.log('Map entry, service link, reused canvas, stairs, separate levels, branch and Tochomae transfers passed.')

  await size(phone)
  await start('line=YS&from=0&dir=1&mode=ride&lang=ja','ride')
  await key('KeyT');await key('KeyT')
  await p.waitForFunction(()=>document.querySelector('#next-id').textContent==='YS02'&&!document.querySelector('#alight').hidden,null,{timeout:95000})
  await key('KeyE');await ready('platform')
  assert.equal((await records()).length,1)
  await linkTo('M',8,-1)
  await skipToDoors();await key('KeyE');await ready('ride')
  await key('KeyT');await key('KeyT')
  await p.waitForFunction(()=>document.querySelector('#next-id').textContent==='AK08'&&!document.querySelector('#alight').hidden,null,{timeout:95000})
  await key('KeyE');await ready('platform')
  const legs=await records()
  assert.deepEqual(legs.map(v=>[v.code,v.from,v.to,v.automatic]),[['M',8,7,true],['S',0,1,true]])
  await key('KeyP');await tap('#pause-layer [data-do=records]');await shot('history')
  await key('Escape');await act('exit');await show('#card')
  assert.deepEqual(await records(),legs)
  assert.deepEqual(faults,[])
  console.log('Two arrivals and a line transfer recorded exactly the two completed sections.')
}finally{
  if(faults.length)console.error(faults)
  await browser.close()
}
