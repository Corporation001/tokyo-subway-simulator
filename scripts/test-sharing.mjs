// Exercise the real game and its mixer. Keep the clipboard and share sheet
// local to each test page so verification never publishes a player's trip.
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {chromium} from 'playwright'
const base='http://127.0.0.1:'+Number(process.env.PORT||5287)
const browser=await chromium.launch({
  ...(process.env.CHROME?{executablePath:process.env.CHROME}:existsSync(chromium.executablePath())?{}:{channel:'chrome'}),
  args:['--autoplay-policy=document-user-activation-required']
})
const errors=[]
async function open(query,width=320,height=568){
  const page=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true,locale:'ja-JP',
    reducedMotion:width===320?'reduce':'no-preference',serviceWorkers:'block'})
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',route=>{
    const u=new URL(route.request().url())
    if(u.origin!==base)return route.abort()
    if(u.pathname==='/api/live')return route.fulfill({json:{now:Date.now(),trains:[],estimates:[],lines:{},feeds:{}}})
    return route.continue()
  })
  await page.addInitScript(()=>{
    if(!localStorage.getItem('ts:prefs:v1')){
      localStorage.setItem('ts:prefs:v1',JSON.stringify({mascon:'slider',powerKey:'down',assist:false,volume:.6}))
      localStorage.setItem('ts:language:v1','en')
    }
    window.copies=[]
    window.shares=[]
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>{
      if(window.denied)throw new DOMException('Blocked','NotAllowedError')
      window.copies.push(s)
    }}})
    Object.defineProperty(navigator,'share',{value:async data=>{
      if(window.cancelShare)throw new DOMException('Cancelled','AbortError')
      window.shares.push(data)
    }})
    const connect=AudioNode.prototype.connect
    AudioNode.prototype.connect=function(to,...args){
      const result=connect.call(this,to,...args)
      if(to===this.context.destination){
        window.mixer=this
        window.analyser=this.context.createAnalyser()
        connect.call(this,window.analyser)
      }
      return result
    }
    window.resumes=0
    window.AudioContext=class extends AudioContext{
      constructor(...args){
        super(...args)
        // An installed browser may already allow autoplay. Force the same
        // initial idle state on that browser, retaining real resume and DSP.
        if(this.state==='running')void this.suspend()
      }
      resume(){window.resumes++;return super.resume()}
    }
  })
  const go=url=>page.goto(url,{waitUntil:'domcontentloaded'})
  await go(base+'/?'+query)
  const at=s=>page.locator(s).first(),tap=s=>at(s).tap({timeout:12000})
  const key=code=>page.keyboard.press(code)
  const visible=(selector,timeout=30000)=>at(selector).waitFor({timeout})
  const ready=async()=>{
    await visible('#view',60000)
    await at('#loading').waitFor({state:'hidden',timeout:120000})
    assert.equal(await at('#toast').isVisible(),false)
  }
  const sound=async()=>{
    await page.waitForFunction(()=>{
      const a=window.analyser,f=new Float32Array(a.fftSize)
      a.getFloatTimeDomainData(f)
      return window.resumes>0&&window.mixer.context.state==='running'&&f.every(Number.isFinite)&&f.some(n=>Math.abs(n)>.00001)
    },undefined,{timeout:12000})
  }
  const checkIdle=async()=>{
    await ready()
    assert.deepEqual(await page.evaluate(()=>[window.mixer.context.state,window.resumes,localStorage.getItem('ts:language:v1'),
      JSON.parse(localStorage.getItem('ts:prefs:v1'))]),['suspended',0,'en',{mascon:'slider',powerKey:'down',assist:false,volume:.6}])
  }
  const screen=async tag=>{
    if(!process.env.VERIFY_DIR)return
    const dir=join(process.env.VERIFY_DIR,'screenshots')
    await mkdir(dir,{recursive:true})
    await page.screenshot({path:join(dir,'sharing-'+tag+'.png')})
  }
  const inView=async selector=>{
    const controls=await page.locator(selector).evaluateAll(nodes=>nodes.filter(b=>b.offsetWidth).map(b=>{
      const r=b.getBoundingClientRect()
      const hit=b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
      return [b.id||b.dataset.do||b.dataset.act,hit&&r.left>=0&&r.top>=0&&r.bottom<=innerHeight&&r.right<=innerWidth&&b.scrollWidth<=b.clientWidth+1]
    }))
    assert.ok(controls.length&&controls.every(([,ok])=>ok),JSON.stringify(controls))
  }
  const param=k=>new URL(page.url()).searchParams.get(k)
  const copied=()=>page.evaluate(()=>window.copies.at(-1))
  const shared=()=>page.evaluate(()=>window.shares.at(-1))
  return {page,go,at,tap,key,visible,ready,checkIdle,sound,screen,inView,param,copied,shared}
}

async function mapLinks(){
  const {page,at,tap,key,visible,screen,inView,param,copied,shared}=await open('line=FK&from=13&dir=1&service=rapid&lang=ja&score=99&photo=0')
  await visible('#card')
  assert.match(await at('#card').innerText(),/東陽町/)
  assert.match(await at('.journey-source').innerText(),/快速/)
  await inView('.actions button');await screen('map')
  assert.equal(param('score'),null)
  await tap('[data-do=copy-link]')
  const link=await copied()
  assert.equal(link,base+'/?line=FK&from=13&dir=1&service=rapid&lang=ja')
  await tap('[data-do=share-link]')
  assert.equal((await shared()).url,link)
  await tap('[data-do=link-options]')
  for(const [width,height] of [[320,568],[375,667],[390,844],[568,320],[844,390]]){
    await page.setViewportSize({width,height})
    await inView('#modal .share-actions button,[data-link-mode]')
  }
  await tap('[data-link-mode=drive]');await tap('#copy-mode')
  assert.equal(await copied(),link+'&mode=drive')
  await tap('[data-link-mode=ride]');await tap('#share-mode')
  assert.equal((await shared()).url,link+'&mode=ride')
  await screen('options')
  await page.evaluate(()=>{window.cancelShare=true})
  await tap('#share-mode')
  assert.equal(await page.evaluate(()=>window.copies.length),2)
  await page.evaluate(()=>{window.denied=true})
  await tap('#copy-mode')
  assert.equal(await at('#modal[data-kind=copy] textarea').inputValue(),link+'&mode=ride')
  await key('Escape')
  await tap('[data-lang=en]')
  assert.equal(param('service'),'rapid');assert.equal(param('lang'),'en')
  await page.close()
}

async function ride(){
  const {page,at,tap,key,visible,checkIdle,sound,screen,param,copied}=await open('line=FK&from=13&dir=1&service=rapid&lang=en&mode=ride',390,844)
  await checkIdle()
  assert.equal(await at('#game').getAttribute('data-mode'),'ride')
  assert.match(await at('.run-type').innerText(),/Rapid/)
  await tap('[data-view=cab]');await sound()
  await key('KeyG');await visible('#card');assert.equal(param('mode'),null)
  await tap('[data-lang=ja]');await key('KeyG')
  assert.equal(param('mode'),'ride');assert.equal(param('lang'),'ja')
  assert.equal(param('service'),'rapid')
  assert.match(await at('.run-type').innerText(),/快速/)
  await key('KeyP');await tap('[data-act=copy-trip]')
  const message=await copied()
  assert.doesNotMatch(message,/スコア|誤差|補助|点| cm/)
  assert.ok(message.endsWith(page.url()))
  await screen('ride')
  await key('KeyP');await key('KeyC')
  assert.equal(param('mode'),'drive')
  await key('KeyG');await tap('[data-line=G]')
  await page.reload({waitUntil:'domcontentloaded'})
  await visible('#card')
  assert.equal(param('mode'),null);assert.equal(param('line'),'AY')
  assert.equal(await page.locator('#view').count(),0)
  await page.close()
}

async function drive(){
  const {page,at,tap,key,visible,ready,checkIdle,sound,screen,inView,param,copied,shared}=
    await open('line=AY&from=16&dir=1&service=local&mode=drive&lang=ja&score=100')
  await checkIdle()
  assert.equal(await at('#game').getAttribute('data-mode'),'drive')
  assert.equal(param('score'),null)
  await key('Space');await sound()
  await visible('#door:has-text("再開扉")')
  const previous=await page.evaluate(async()=>{await window.mixer.context.suspend();return window.resumes})
  await tap('#assist');await sound()
  assert.ok(await page.evaluate(()=>window.resumes)>previous)
  // A paused arrival keeps the HUD mounted. Inspect its actual layout
  // underneath the pause menu without advancing the five-second notice.
  const checkArrival=async()=>{
    for(const [width,height] of [[568,320],[667,375],[844,390],[960,600],[320,568]]){
      await page.setViewportSize({width,height})
      await inView('#pause-layer .share-actions button,[data-act=resume]')
      const overlaps=await page.evaluate(()=>{
        const score=document.querySelector('#leg-score').getBoundingClientRect()
        if(!score.width)return ['missing score']
        const controls='#heads-up button:not(#leg-score button),.speedo,.mascon-panel,.hud-identity,#state-pill'
        return Array.from(document.querySelectorAll(controls)).filter(b=>{
          const r=b.getBoundingClientRect()
          return Math.min(r.right,score.right)-Math.max(r.left,score.left)>1&&
            Math.min(r.bottom,score.bottom)-Math.max(r.top,score.top)>1
        }).map(b=>b.id||b.dataset.act||b.className)
      })
      assert.deepEqual(overlaps,[],width+' × '+height+' overlaps '+overlaps.join(', '))
    }
  }
  const power=async()=>{
    await visible('#mascon[aria-disabled=false]')
    for(let n=0;n<5;n++)await key('ArrowDown')
    assert.equal(await at('#notch').innerText(),'P5')
  }
  await key('KeyT');await key('KeyT');await power()
  await visible('#leg-score',90000)
  await key('KeyT')
  await screen('arrival')
  await inView('#door,#assist,#horn,#leg-score button')
  await tap('#leg-score button')
  await visible('#pause-layer')
  await checkArrival()
  await tap('[data-act=copy-trip]');await tap('[data-act=share-trip]')
  const arrival=await copied(),data=await shared()
  assert.equal(arrival,data.text+'\n'+data.url)
  assert.ok(arrival.endsWith(page.url()))
  assert.match(arrival,/稲荷町 → 田原町.*手動運転/)
  assert.match(arrival,/停車スコア \d+点\n停車誤差 \d+ cm.* m）\nブレーキ補助あり/)
  await tap('[data-act=resume]');await tap('#assist')
  await key('KeyG');await tap('[data-lang=en]');await key('KeyG')
  await key('KeyP');await checkArrival();await screen('pause');await tap('[data-act=copy-trip]')
  assert.match(await copied(),/Brake assist on/)
  await key('KeyP')
  await tap('#door');await visible('#door:has-text("Close doors")')
  await key('KeyT');await key('KeyT');await tap('#door');await power()
  await visible('#door:has-text("Adjust stop")',90000)
  await tap('#door')
  await visible('#door:has-text("Open doors")')
  await tap('#door')
  await visible('[data-act=turn]')
  await page.setViewportSize({width:568,height:320})
  await screen('end')
  await inView('#pause-layer .share-actions button,[data-act=turn],[data-act=exit]')
  await tap('[data-act=copy-trip]');await tap('[data-act=share-trip]')
  const end=await copied(),final=await shared()
  assert.equal(end,final.text+'\n'+final.url)
  assert.match(end,/Tawaramachi → Asakusa.*Manual drive/)
  assert.match(end,/Try this drive · Inaricho → Asakusa/)
  assert.match(end,/0 pts\nRepositioned · original error \d+\.\d+ m past the mark.* cm\)\nBrake assist off/)
  assert.match(end,/2 manual stops.*1 assisted, 1 repositioned/)
  assert.equal(final.url,base+'/?line=AY&from=16&dir=1&service=local&lang=en&mode=drive')
  await tap('[data-act=turn]');await ready()
  assert.equal(param('dir'),'-1');assert.equal(param('from'),'18');assert.equal(param('mode'),'drive')
  await key('KeyP');await tap('[data-act=copy-trip]')
  assert.doesNotMatch(await copied(),/score|assist|repositioned|pts/i)
  await tap('[data-act=exit]');await visible('#card')
  assert.equal(param('mode'),null);assert.equal(param('from'),'18')
  await page.close()
}

try{
  await mapLinks()
  console.log('Map, mode picker, mobile layouts, share cancellation and denied clipboard passed.')
  await ride()
  console.log('Direct rapid ride, tap to enable audio, language, mode, map and reload passed.')
  await drive()
  assert.deepEqual(errors,[])
  console.log('Manual drive, first key, resumed audio, arrival, adjusted terminus, sharing and return passed.')
}finally{await browser.close()}
