// Exercise the production HUD with real Chromium input, without a live feed.
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {chromium} from 'playwright'

const base='http://127.0.0.1:'+Number(process.env.PORT||5287)
const browser=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:
  existsSync(chromium.executablePath())?{}:{channel:'chrome'})
try{
  const page=await browser.newPage({viewport:{width:1366,height:812},locale:'ja-JP',hasTouch:true,serviceWorkers:'block'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',route=>{
    const u=new URL(route.request().url())
    return u.origin!==base||u.pathname==='/api/live'?route.abort():route.continue()
  })
  const press=code=>page.keyboard.press(code)
  const lever=page.getByRole('slider',{name:'マスコン'})
  const mark=n=>page.locator('[data-notch="'+n+'"]')
  const button=act=>page.locator('[data-act="'+act+'"]:visible').first()
  const choose=(pref,val)=>page.locator('[data-pref="'+pref+'"][data-val="'+val+'"]').click()
  const notch=async expected=>{
    assert.equal(await page.locator('#notch').innerText(),expected)
    if(await page.locator('#mascon').isVisible()){
      const selected=page.locator('#mascon .selected')
      assert.equal(await selected.textContent(),expected)
      assert.equal(await selected.getAttribute('data-notch'),await page.locator('#mascon').getAttribute('aria-valuenow'))
    }
  }
  const centre=async el=>{
    const {x,y,width,height}=await el.boundingBox()
    return {x:x+width/2,y:y+height/2}
  }
  const move=async el=>{
    const {x,y}=await centre(el)
    await page.mouse.move(x,y)
  }
  const grip=page.locator('#mascon .grip')
  const assertLayout=async()=>{
    const blocked=await page.evaluate(()=>{
      const panels=['.views','.console','.mascon-panel','.speedo']
      const rects=panels.map(sel=>document.querySelector(sel).getBoundingClientRect())
      return panels.filter((_,i)=>{
        const a=rects[i]
        return a.top<0||a.left<0||a.bottom>innerHeight||a.right>innerWidth||rects.some((b,j)=>
          i!==j&&a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom)
      })
    })
    assert.deepEqual(blocked,[],JSON.stringify(page.viewportSize())+' clipped or overlapping controls')
  }
  await page.goto(base+'/?lang=ja',{waitUntil:'domcontentloaded'})
  await page.locator('[data-do=drive]:visible').first().click()
  await page.waitForSelector('#game[data-mode=drive] #view',{timeout:60000})
  await page.waitForSelector('#loading',{state:'hidden',timeout:120000})
  assert.ok(await lever.isVisible(),'A new driver has a vertical master controller')
  await assertLayout()
  assert.ok(await lever.isDisabled())
  await page.keyboard.down('KeyS')
  await notch('N')
  await press('Space')
  await page.waitForSelector('#mascon[aria-disabled=false]')
  await page.keyboard.down('KeyS')
  await page.keyboard.up('KeyS')
  await notch('N')
  assert.equal(await page.locator('#hint kbd').innerText(),'↓')
  await press('KeyP')
  await button('settings').click()
  await choose('powerKey','up')
  await press('Escape');await press('KeyP')
  assert.equal(await page.locator('#hint kbd').innerText(),'↑')
  await press('ArrowDown');await notch('B1')
  await press('KeyW');await notch('N')
  await press('KeyP');await button('settings').click()
  await choose('powerKey','down')
  await press('Escape');await press('KeyP')
  assert.equal(await page.locator('#hint kbd').innerText(),'↓')
  await press('ArrowDown');await notch('P1')
  await press('KeyS');await notch('P2')
  await press('KeyW');await notch('P1')
  await press('KeyN');await notch('N')
  await press('ArrowUp');await notch('B1')
  await press('KeyB');await notch('非常')
  await lever.focus()
  await press('ArrowRight');await notch('B8')
  await press('End');await notch('P5')
  await press('Home');await notch('非常')
  // In the initial Ginza cab at 1366×812 the neutral grip is just below the
  // two monitors. Drag the physical handle without touching the HUD.
  await press('KeyN')
  const paint=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
  await paint()
  await page.mouse.move(670,714);await page.mouse.down()
  await page.mouse.move(670,801,{steps:8});await notch('P5')
  await page.mouse.move(670,714,{steps:8});await notch('N')
  await page.mouse.move(670,585,{steps:10});await notch('非常')
  await page.mouse.up()
  await press('KeyN')
  // Elsewhere on the same canvas a drag still looks around.
  await page.mouse.move(680,470);await page.mouse.down()
  await page.mouse.move(680,330,{steps:5});await page.mouse.up()
  await notch('N')
  await press('KeyR')
  for(const [i,label] of ['非常','B8','B7','B6','B5','B4','B3','B2','B1','N','P1','P2','P3','P4','P5'].entries()){
    await mark(i-9).click()
    await notch(label)
    assert.ok(Math.abs((await centre(grip)).y-(await centre(mark(i-9))).y)<1,label+' grip alignment')
  }
  await move(grip);await page.mouse.down()
  await move(mark(0));await notch('N')
  await move(mark(-4));await notch('B4')
  await page.mouse.move(550,15);await notch('非常')
  await page.mouse.move(550,810);await notch('P5')
  await page.mouse.up();await move(mark(0));await notch('P5')
  await move(grip);await page.mouse.down()
  await press('KeyB');await move(mark(0));await page.mouse.up()
  await notch('非常')
  await button('neutral').click()
  await move(grip);await page.mouse.down()
  await press('KeyG')
  const canvas=await page.locator('#view').elementHandle()
  await page.locator('[data-lang=en]').click()
  await page.locator('#continue').click()
  await move(mark(4));await page.mouse.up()
  await notch('N')
  assert.ok(await canvas.evaluate(el=>el===document.querySelector('#view')))
  assert.ok(await page.getByRole('slider',{name:'Master controller'}).isVisible())
  // At P5 the left edge of the grip is behind the long English view labels
  // if the view switcher does not leave room for the handle.
  await mark(5).click();await paint()
  assert.equal(await page.evaluate(()=>document.elementFromPoint(626,766)?.id),'view')
  await press('KeyN')
  console.log('Both key layouts, all 15 notches, 3D grip, mouse capture, emergency override and same-cab language switch passed.')

  // Real touch input through Chromium, including a second finger and cancellation.
  const cdp=await page.context().newCDPSession(page)
  const touch=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints})
  for(const [width,height] of [[1280,720],[320,568],[390,844],[568,320]]){
    await page.setViewportSize({width,height})
    await assertLayout()
    await button('neutral').tap()
    const start=await centre(grip)
    const point=async n=>({x:start.x,y:(await centre(mark(n))).y,id:1})
    // Chromium can return from dispatchTouchEvent before the coalesced move.
    const drag=async (n,...others)=>{
      await touch('touchMove',await point(n),...others)
      await page.locator('#mascon[aria-valuenow="'+n+'"]').waitFor({timeout:2000})
    }
    await touch('touchStart',{...start,id:1})
    await drag(5)
    await notch('P5')
    await touch('touchStart',await point(5),{...await point(-7),id:2})
    await notch('P5')
    await drag(-5,{...await point(-7),id:2})
    await notch('B5')
    await touch('touchCancel')
    await mark(0).tap();await notch('N')
    await mark(-9).tap();await notch('EB')
    await button('neutral').tap();await notch('N')
    await button('emergency').tap();await notch('EB')
  }
  // A second finger may make an explicit emergency stop while power is held.
  await button('neutral').tap()
  const finger={...await centre(grip),id:1}
  const other={...await centre(button('emergency')),id:2}
  await touch('touchStart',finger)
  await touch('touchStart',finger,other)
  await touch('touchMove',{...finger,y:(await centre(mark(5))).y},other)
  await touch('touchEnd')
  await notch('EB')
  await page.setViewportSize({width:1366,height:812})
  await press('KeyP');await button('settings').click()
  await choose('mascon','buttons')
  await press('Escape');await press('KeyP')
  await notch('EB')
  assert.ok(await page.locator('#mascon').isHidden())
  await press('KeyN')
  await button('power').click();await notch('P1')
  await button('brake').tap();await notch('N')
  await move(button('brake'));await page.mouse.down()
  await page.waitForFunction(()=>/^B[2-8]$/.test(document.querySelector('#notch').textContent))
  await press('KeyN');await page.mouse.up()
  await button('power').click();await notch('P1')
  await press('KeyC')
  assert.ok(await page.locator('#driver').isHidden())
  await press('KeyC');await notch('N')
  await press('KeyP');await button('settings').click()
  await choose('powerKey','up')
  await page.locator('#modal [data-do=help]').click()
  assert.match(await page.locator('.keys').innerText(),/More power\s*↑ \/ W/)
  await press('Escape');await press('KeyP')
  await press('ArrowUp');await notch('P1')
  await press('KeyS');await notch('N')
  await press('KeyP');await button('exit').click()
  await page.reload({waitUntil:'domcontentloaded'})
  await page.locator('[data-do=settings]:visible').first().click()
  for(const [k,v] of [['mascon','buttons'],['powerKey','up']]){
    assert.equal(await page.locator('[data-pref="'+k+'"][aria-pressed=true]').getAttribute('data-val'),v)
  }
  assert.deepEqual(errors,[])
  console.log('Touch, second finger, cancellation, legacy buttons, mode switch, help and saved preferences passed.')
}finally{await browser.close()}
