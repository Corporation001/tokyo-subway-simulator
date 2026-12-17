// PORT, VERIFY_DIR (absolute), and optionally CHROME. The preview is owned by the caller.
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {mkdir,writeFile} from 'node:fs/promises'
import {isAbsolute,join} from 'node:path'
import {chromium} from 'playwright'

const {PORT,VERIFY_DIR,CHROME}=process.env
assert.ok(VERIFY_DIR&&isAbsolute(VERIFY_DIR),'VERIFY_DIR must be an absolute output directory')
const viewport={width:1366,height:812}
const screenshots=[]
const performanceReport={status:'failed',method:'Headless requestAnimationFrame intervals in a moving cab. No FPS target or physical display measurement.',viewport,screenshots}
const audioReport={status:'failed',method:'Parallel AnalyserNode snapshots at the game mixer output. No speaker or listening test.'}
const issues=[]
const reason=error=>String(error.message??error).split(/\r?\n/)[0].replace(/[A-Za-z]:[\\/].*$/,'[path]').slice(0,220)

// Observe the actual destination connection once. Do not replace the context,
// reroute sound or add anything to the game mix.
function observeMixer(){
  if(!window.AudioNode)return
  const connect=AudioNode.prototype.connect
  AudioNode.prototype.connect=function(destination,...args){
    const result=connect.call(this,destination,...args)
    if(destination===this.context.destination){
      window.__rideOutput=this
      AudioNode.prototype.connect=connect
    }
    return result
  }
}

async function measureAudio(){
  const mixer=window.__rideOutput
  if(!mixer)throw Error('No Web Audio connection to the destination')
  const ctx=mixer.context
  const info={node:mixer.constructor.name,state:ctx.state,sampleRateHz:ctx.sampleRate}
  if(ctx.state!=='running')return {...info,reason:'AudioContext is not running'}
  const split=ctx.createChannelSplitter(2)
  const taps=[0,1].map(channel=>{
    const analyser=ctx.createAnalyser()
    analyser.fftSize=2048
    split.connect(analyser,channel)
    return {analyser,buffer:new Float32Array(analyser.fftSize),peak:0,sumSquares:0}
  })
  mixer.connect(split)
  try{
    const start=ctx.currentTime
    let snapshots=0
    for(let i=0;i<20;i++){
      await new Promise(resolve=>setTimeout(resolve,60))
      for(const tap of taps){
        tap.analyser.getFloatTimeDomainData(tap.buffer)
        for(const sample of tap.buffer){
          if(!Number.isFinite(sample))throw Error('Non-finite audio sample')
          tap.peak=Math.max(tap.peak,Math.abs(sample))
          tap.sumSquares+=sample*sample
        }
      }
      snapshots++
    }
    const elapsedSeconds=ctx.currentTime-start
    const channels=taps.map(tap=>({peak:tap.peak,rms:Math.sqrt(tap.sumSquares/(snapshots*tap.buffer.length))}))
    const signal=channels.some(c=>c.peak>0)
    const result={...info,endState:ctx.state,elapsedSeconds,snapshots,samplesPerSnapshot:taps[0].buffer.length,channels,signal}
    if(ctx.state!=='running'||elapsedSeconds<=0)return {...result,reason:'Audio clock stopped'}
    if(!signal)return {...result,reason:'Silent mixer output'}
    return result
  }finally{
    mixer.disconnect(split)
    split.disconnect()
  }
}

async function measureFrames(){
  const canvas=document.querySelector('#view')
  const gl=canvas.getContext('webgl2')
  if(!gl||gl.isContextLost())throw Error('WebGL 2 unavailable')
  const extension=gl.getExtension('WEBGL_debug_renderer_info')
  const renderer=gl.getParameter(extension?.UNMASKED_RENDERER_WEBGL??gl.RENDERER)
  const kmh=document.querySelector('#kmh')
  const pause=document.querySelector('#pause-layer')
  const next=()=>new Promise(resolve=>requestAnimationFrame(resolve))
  const intervals=[],resolutions=[]
  const start=await next()
  let now=start,minKmh=Infinity,maxKmh=0
  for(;;){
    const speed=Number(kmh.textContent)
    if(!(speed>0)||!pause.hidden||document.hidden||!canvas.isConnected||gl.isContextLost())
      throw Error('Moving ride interrupted during frame measurement')
    minKmh=Math.min(minKmh,speed)
    maxKmh=Math.max(maxKmh,speed)
    const {width,height}=canvas,last=resolutions.at(-1)
    if(!width||!height)throw Error('Empty WebGL drawing buffer')
    if(width!==last?.width||height!==last?.height)resolutions.push({atMs:now-start,width,height})
    if(now-start>=5000)break
    const previous=now
    now=await next()
    intervals.push(now-previous)
  }
  const sorted=[...intervals].sort((a,b)=>a-b)
  if(!sorted.length||sorted[0]<=0)throw Error('Invalid animation frame timestamps')
  const n=sorted.length,elapsedMs=now-start
  return {renderer,devicePixelRatio,elapsedMs,minKmh,maxKmh,resolutions,intervalCount:n,
    meanFps:1000*n/elapsedMs,medianMs:(sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2,
    p95Ms:sorted[Math.ceil(n*.95)-1],maxMs:sorted.at(-1),intervalsMs:intervals.map(v=>+v.toFixed(3))}
}

async function run(browser,origin){
  const context=await browser.newContext({viewport,locale:'ja-JP',timezoneId:'Asia/Tokyo',serviceWorkers:'block'})
  await context.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin!==origin){
      issues.push('Blocked external request')
      return route.abort()
    }
    // Even a loopback preview can proxy real feeds. Use the game's offline path.
    if(url.pathname==='/api/live')return route.abort()
    return route.continue()
  })
  await context.routeWebSocket('**/*',socket=>socket.close())
  await context.addInitScript(observeMixer)
  const page=await context.newPage()
  page.on('pageerror',e=>issues.push(reason(e)))
  page.on('response',r=>{if(r.status()>=400)issues.push('HTTP '+r.status()+' '+new URL(r.url()).pathname)})
  const shot=async name=>{
    const file='screenshots/'+name+'.png'
    await page.screenshot({path:join(VERIFY_DIR,file),timeout:30000})
    screenshots.push(file)
  }
  const settle=()=>page.evaluate(async()=>{
    await document.fonts.ready
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
  })
  await page.goto(origin+'/',{waitUntil:'networkidle',timeout:60000})
  for(const lang of ['ja','en']){
    if(lang==='en')await page.locator('[data-lang="en"]').click()
    assert.equal(await page.locator('html').getAttribute('lang'),lang)
    assert.match(await page.locator('#card').innerText(),lang==='ja'?/青山線/:/Aoyama Line/)
    await page.locator('.train-photo').evaluate(img=>img.decode())
    await page.locator('#base-map').waitFor()
    await settle()
    await shot('map-'+lang)
  }
  await page.locator('[data-lang="ja"]').click()
  assert.match(await page.locator('#card').innerText(),/AY09/)
  await page.locator('[data-do="ride"]:visible').first().click()
  await page.locator('#view').waitFor({timeout:60000})
  await page.locator('#loading').waitFor({state:'hidden',timeout:120000})
  await page.locator('#game[data-mode="ride"] [data-view="passenger"][aria-pressed="true"]').waitFor()
  await settle()
  await shot('passenger-ja')
  await page.waitForFunction(()=>Number(document.querySelector('#kmh')?.textContent)>2,null,{timeout:60000})
  await page.keyboard.press('KeyC')
  await page.locator('#game[data-mode="drive"] [data-view="cab"][aria-pressed="true"]').waitFor()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  assert.equal(await page.locator('#notch').innerText(),'P2')
  await settle()
  const moving=async()=>{
    assert.ok(await page.locator('#pause-layer').isHidden(),'Game paused')
    assert.ok(Number(await page.locator('#kmh').textContent())>0,'Train stopped')
  }
  await moving()
  await shot('cab-ja')
  await settle()
  try{
    Object.assign(performanceReport,await page.evaluate(measureFrames))
    performanceReport.status='passed'
  }catch(error){performanceReport.reason=reason(error)}
  try{
    await moving()
    Object.assign(audioReport,await page.evaluate(measureAudio))
    await moving()
    if(!audioReport.reason)audioReport.status='passed'
  }catch(error){audioReport.reason=reason(error)}
  const canvas=await page.locator('#view').elementHandle()
  await page.keyboard.press('KeyG')
  await page.locator('[data-lang="en"]').click()
  await page.locator('#continue').click()
  await page.locator('#game[data-mode="drive"] [data-view="cab"][aria-pressed="true"]').waitFor()
  assert.ok(await canvas.evaluate(el=>el===document.querySelector('#view')))
  assert.match(await page.locator('#heads-up').innerText(),/Aoyama Line/)
  await settle()
  await shot('cab-en')
}

let browser,timer
try{
  assert.ok(/^\d+$/.test(PORT)&&Number(PORT)>0&&Number(PORT)<=65535,'Invalid PORT')
  await mkdir(join(VERIFY_DIR,'screenshots'),{recursive:true})
  const executablePath=CHROME||(existsSync(chromium.executablePath())?chromium.executablePath():undefined)
  browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{channel:'chrome'}),
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
  performanceReport.browser=audioReport.browser=browser.version()
  await Promise.race([
    run(browser,'http://127.0.0.1:'+Number(PORT)),
    new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Ride measurement timed out')),300000)})
  ])
}catch(error){issues.push(reason(error))}
finally{
  clearTimeout(timer)
  try{await browser?.close()}catch(error){issues.push(reason(error))}
  for(const [name,report] of [['performance',performanceReport],['audio',audioReport]]){
    if(issues.length){
      report.status='failed'
      report.issues=issues.slice(0,10)
      report.reason??=issues[0]
    }
    if(report.status!=='passed')process.exitCode=1
    await writeFile(join(VERIFY_DIR,name+'.json'),JSON.stringify(report,null,2)+'\n')
    console.log(name,report.status,report.reason??'')
  }
}
