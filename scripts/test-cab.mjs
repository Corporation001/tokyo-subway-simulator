// Run from the project root with node scripts/test-cab.mjs [--trace].
// Exercise the real canvas textures without starting the game, a server or a live feed.
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {chromium} from 'playwright'
import {build} from 'vite'

const fixture='cab-fixture.js'
const [{output}]=await build({
  configFile:false,publicDir:false,logLevel:'warn',
  plugins:[{
    name:'cab-fixture',
    resolveId:id=>id.endsWith(fixture)?id:null,
    load:id=>id.endsWith(fixture)?`
      import '@fontsource-variable/inter'
      import '@fontsource-variable/noto-sans-jp'
      import '@fontsource/barlow-condensed/600.css'
      export {printing,preloadTrainAds,placard,screen} from './src/train/printing.ts'
      export {loadNetwork} from './src/lines.ts'
      export {setLanguage,serviceType} from './src/i18n.ts'
      export {departures} from './src/services.ts'
      export {displayCode,displayLine} from './src/identity.ts'
    `:null
  }],
  build:{write:false,lib:{entry:fixture,formats:['iife'],name:'cabFixture'}}
})

const browser=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:
  existsSync(chromium.executablePath())?{}:{channel:'chrome'})
try {
  const page=await browser.newPage({locale:'ja-JP'})
  await page.route('**/*',route=>{
    const path=new URL(route.request().url()).pathname
    if(path==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Cab test</title>'})
    if(path==='/art/car-ads.png'||path==='/data/rail.json')return route.fulfill({path:'public'+path})
    return route.abort()
  })
  await page.goto('http://127.0.0.1/')
  await page.addStyleTag({content:output.find(file=>file.type==='asset').source})
  await page.addScriptTag({content:output.find(file=>file.type==='chunk').code})
  const {errors,summary,trace}=await page.evaluate(async verbose=>{
    const {printing,preloadTrainAds,placard,screen,loadNetwork,setLanguage,displayCode,displayLine,departures,serviceType}=cabFixture
    const lines=Object.values(await loadNetwork())
    const stops=lines.flatMap(line=>line.stops)
    const [,inter,barlow,noto]=await Promise.all([
      preloadTrainAds(),
      document.fonts.load('700 45px "Inter Variable"','1234567890 TOKYO SUBWAY'),
      document.fonts.load('600 31px "Barlow Condensed"','Nishi-shinjuku-gochome'),
      document.fonts.load('700 45px "Noto Sans JP Variable"',stops.map(s=>s.name).join('')+'出口停先発各駅停車方面号車優先席')
    ])
    if(!inter.length||!barlow.length||!noto.length)throw Error('Cab fonts did not load')

    // Only the UVs used by driverCab and cabFittings. Passenger signs share these canvases.
    const panels=['cabStrip','status','driver','breakers','runSheet','notch','turnLabel','buttonLabel','lockLabel','safety','register']
    const monitors=['speed','consist']
    const errors=[],trace=[],draws=[]
    const summary={lines:lines.length,stops:stops.length,frames:0,fastRuns:0,labels:0,mostCompressed:{}}
    const check=(ok,msg)=>{if(!ok&&errors.length<30)errors.push(msg)}
    const ctx=CanvasRenderingContext2D.prototype
    // Remember the most recent label backing (buttons, indicators, timetable rows).
    const boxes=new WeakMap()
    for(const method of ['rect','roundRect']){
      const original=ctx[method]
      ctx[method]=function(x,y,w,h){
        const t=this.getTransform()
        boxes.set(this,{left:x+t.e,top:y+t.f,right:x+t.e+w,bottom:y+t.f+h})
        return original.apply(this,arguments)
      }
    }
    const original=ctx.fillText
    ctx.fillText=function(value,x,y,maxWidth){
      original.apply(this,arguments)
      const m=this.measureText(value),t=this.getTransform()
      // Chrome fits maxWidth horizontally before applying canvas transforms.
      const fit=Math.min(1,(maxWidth??Infinity)/m.width)
      const anchor=t.transformPoint({x,y})
      const corners=[]
      for(const dx of [-m.actualBoundingBoxLeft,m.actualBoundingBoxRight])
        for(const dy of [-m.actualBoundingBoxAscent,m.actualBoundingBoxDescent])
          corners.push(t.transformPoint({x:x+dx*fit,y:y+dy}))
      const xs=corners.map(p=>p.x),ys=corners.map(p=>p.y)
      draws.push({canvas:this.canvas,value,x:anchor.x,y:anchor.y,fit,box:boxes.get(this),
        left:Math.min(...xs),top:Math.min(...ys),right:Math.max(...xs),bottom:Math.max(...ys)})
    }
    const japanese=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]/u
    function inspect(printer,tag,lang,staticLabels=false){
      const text={},batch=draws.splice(0)
      summary.frames++
      for(const area of staticLabels?[...panels,...monitors]:monitors){
        const fixed=panels.includes(area)
        const canvas=(fixed?printer.atlas:printer.display).image
        const [u,v,w,h]=(fixed?placard:screen)[area]
        const x=u*canvas.width,y=v*canvas.height,right=x+w*canvas.width,bottom=y+h*canvas.height
        const labels=batch.filter(d=>d.canvas===canvas&&d.x>=x&&d.x<=right&&d.y>=y&&d.y<=bottom)
        text[area]=labels.map(d=>d.value)
        check(labels.length,tag+' missing '+area)
        if(lang==='ja'&&area!=='notch')check(text[area].some(s=>japanese.test(s)),tag+' lost Japanese in '+area)
        for(const [i,d] of labels.entries()){
          const at=tag+' '+area+' ('+Math.round(d.x-x)+','+Math.round(d.y-y)+') '+d.value
          if(verbose)trace.push(at)
          summary.labels++
          if(lang==='en')check(!japanese.test(d.value),at+' contains Japanese')
          check(d.left>=x-1&&d.right<=right+1&&d.top>=y-1&&d.bottom<=bottom+1,at+' outside texture UVs')
          const b=d.box
          if(b&&d.x>b.left&&d.x<b.right&&d.y>b.top&&d.y<b.bottom)
            check(d.left>=b.left-1&&d.right<=b.right+1&&d.top>=b.top-1&&d.bottom<=b.bottom+1,at+' outside its label')
          const overlap=labels.slice(0,i).find(a=>Math.min(a.right,d.right)-Math.max(a.left,d.left)>1&&
            Math.min(a.bottom,d.bottom)-Math.max(a.top,d.top)>1)
          check(!overlap,at+' overlaps '+overlap?.value)
          const key=lang+' '+area
          if(d.fit<(summary.mostCompressed[key]?.fit??1))summary.mostCompressed[key]={fit:d.fit,at}
        }
      }
      return text
    }

    for(const {code,train,stops,max} of lines){
      setLanguage('ja')
      const printer=printing(train,stops.at(-1).name,'21S',stops,{calls:stops,type:'各駅停車'},code)
      const {atlas,display}=printer
      const stationary=[0,-3,0,1,stops[0].name,true,max]
      for(const [pass,lang] of ['ja','en','ja'].entries()){
        const tag=code+' '+lang+(pass===2?' restored':''),en=lang==='en'
        const name=s=>en?s.en:s.name
        if(pass){
          const av=atlas.version,dv=display.version
          setLanguage(lang)
          printer.refreshLanguage()
          printer.update(...stationary) // All inputs unchanged. Language must invalidate the cache.
          check(atlas===printer.atlas&&display===printer.display&&atlas.version>av&&display.version>dv,tag+' stale textures')
        }
        const first=inspect(printer,tag,lang,true)
        const schedule=stops.flatMap(stop=>[displayCode(stop.code),name(stop)])
        const actual=first.runSheet.filter(s=>schedule.includes(s))
        check(actual.join('|')===schedule.join('|'),tag+' wrong stop sequence or shortened names')
        check(first.runSheet.some(s=>s.includes(name(displayLine(code)))),tag+' wrong route name')
        check(first.runSheet.some(s=>s.includes('21S')&&s.includes(name(stops.at(-1)))&&
          s.includes(en?'Local':'各駅停車')),tag+' wrong service or destination')
        check(first.register.includes(train.number)&&first.consist.includes(train.number),tag+' wrong vehicle')
        check(first.consist.includes(name(stops[0])),tag+' first station')
        if(pass)check(first.speed.includes('B3')&&first.consist.includes(en?'Right open':'右側開扉'),tag+' lost train state')
        if(pass===2)break
        printer.setCar(train.count-1)
        const frame=(speed,notch,left,right,stop,atStation)=>{
          const state=tag+' '+stop.code+' '+[speed,notch,left,right,atStation].join('/')
          printer.update(speed,notch,left,right,stop.name,atStation,max)
          const doors=en?(left&&right?'Both open':left?'Left open':right?'Right open':'Closed'):
            (left?'左側開扉':right?'右側開扉':'全閉')
          if(!draws.length){
            check(false,state+' displays did not refresh for '+doors)
            return
          }
          const {speed:dial,consist}=inspect(printer,state,lang)
          const level=notch===-9?'EB':notch<0?'B'+(-notch):notch>0?'P'+notch:'N'
          const mode=notch<0?(en?'BRAKE':'ブレーキ'):notch>0?(en?'POWER':'力 行'):(en?'COAST':'惰 行')
          const where=atStation?(en?'AT':'停車駅'):(en?'NEXT':'次駅')
          const car=left||right?(en?'Open':'開'):(en?'Closed':'閉')
          const gauge=[String(max),String(speed),level,mode,'km/h',en?'LIMIT':'制限',en?'NOTCH':'運転']
          check(gauge.every(s=>dial.includes(s)),state+' gauge values')
          check(consist.includes(name(stop)),state+' missing or shortened '+name(stop))
          check(consist.includes(where)&&(!en||consist.includes(displayCode(stop.code))),state+' wrong station indicator')
          check(consist.includes(doors),state+' expected '+doors)
          check(consist.filter(s=>s===car).length===train.count+Number(doors===car),state+' wrong car doors')
          check(consist.includes(String(train.count)),state+' missing last car')
        }
        for(const stop of stops)frame(45,3,0,0,stop,false)
        frame(max+1,0,0,0,stops[0],false)
        frame(12,-9,0,0,stops[0],false)
        frame(0,-3,0,0,stops[0],true)
        frame(0,-3,1,0,stops[0],true)
        if(en)frame(0,-3,1,1,stops[0],true)
        frame(0,-3,0,1,stops[0],true)
      }
      atlas.dispose()
      display.dispose()

      // A fresh English run in reverse also exercises one-column short workings.
      setLanguage('en')
      const calls=stops.slice(0,6).toReversed()
      const reverse=printing(train,stops[0].name,'34',stops,{calls},code)
      const {runSheet}=inspect(reverse,code+' cold en','en',true)
      check(runSheet.includes('km')&&runSheet.some(s=>s.includes('Local to '+stops[0].en)),code+' short service')
      check(calls.every(s=>runSheet.includes(s.en)&&runSheet.includes((s.d/1000).toFixed(1))),code+' short schedule')
      reverse.atlas.dispose()
      reverse.display.dispose()
    }
    for(const line of lines)for(const dir of [1,-1]){
      const seen=new Set(),starts=[...line.stops.keys()]
      if(dir===-1)starts.reverse()
      for(const start of starts)for(const run of departures(line,start,dir).slice(1)){
        if(seen.has(run.id))continue
        seen.add(run.id)
        summary.fastRuns++
        const calls=run.stopIndices.map(i=>line.stops[i])
        setLanguage('ja')
        const printer=printing(line.train,calls.at(-1).name,'21S',line.stops,{type:run.type,calls},line.code)
        for(const lang of ['ja','en']){
          if(lang==='en'){
            setLanguage(lang)
            printer.refreshLanguage()
            printer.update(0,-3,0,1,calls[0].name,true,line.max)
          }
          const label=s=>lang==='en'?s.en:s.name
          const tag=[line.code,dir,run.id,lang].join(' ')
          const {runSheet}=inspect(printer,tag,lang,true)
          const codes=line.stops.map(s=>displayCode(s.code))
          check(runSheet.filter(s=>codes.includes(s)).join()===calls.map(s=>displayCode(s.code)).join(),tag+' pass list')
          check(runSheet.some(row=>row.includes(serviceType(run.type))),tag+' service not on sheet')
          printer.update(51,0,0,0,calls[1].name,false,line.max)
          const {consist}=inspect(printer,tag,lang)
          check(consist.includes(label(calls[1])),tag+' next scheduled stop')
        }
        printer.atlas.dispose();printer.display.dispose()
      }
    }
    return {errors,summary,trace}
  },process.argv.includes('--trace'))
  if(trace.length)console.log(trace.join('\n'))
  console.log(summary)
  assert.equal(summary.lines,14)
  assert.equal(summary.fastRuns,19)
  assert.deepEqual(errors,[])
} finally { await browser.close() }
