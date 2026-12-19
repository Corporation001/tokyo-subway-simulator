import test from 'node:test'
import assert from 'node:assert/strict'
import {Adaptation,metering,roofShadow} from '../src/scene/adaptation.ts'

const close=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<t,`${a} != ${b}`)
const tunnel=metering('day',0,-Infinity,false)
const open=metering('day',0,Infinity,false)

test('the portal only casts a shadow towards the open track when lit from behind',()=>{
  assert.equal(roofShadow(1,.1),0)
  assert.equal(roofShadow(-1,0),36)
  assert.ok(roofShadow(-.7,.11)>roofShadow(-.7,.62))
  close(roofShadow(-.25,.5),2.1)
})

test('tunnel exposure is independent of time of day, lamps and direction of travel',()=>{
  for(const mode of ['day','dusk','night']){
    assert.equal(metering(mode,0,-100,false),tunnel)
    assert.equal(metering(mode,1,-Infinity,true),.8)
    for(const reduced of [true,false]){
      for(let i=-100;i<=100;i++){
        const a=metering(mode,0,i,reduced),b=metering(mode,0,i+1,reduced)
        assert.ok(Math.abs(a-b)<(reduced?.008:.017))
        assert.ok(mode==='night'?a<=b:a>=b)
      }
    }
  }
})

function run(fps,reverse=false,reduced=false,speed=18){
  const model=new Adaptation()
  const result=[]
  for(let i=0;i<=fps*10;i++){
    const t=i/fps,ray=(t-4)*speed*(reverse?-1:1)
    const target=metering('day',0,ray,reduced)
    const y=model.sample(target,1000*t,reduced)
    assert.ok(Number.isFinite(y)&&y>=open-1e-8&&y<=tunnel+1e-8)
    if(i){
      const delta=Math.log2(y/result[i-1].y)
      assert.ok(Math.abs(delta)<=(reduced?.72:1.05)/fps+1e-8)
      assert.ok(reverse?delta>=-1e-8:delta<=1e-8)
    }
    result.push({y,target})
  }
  return result
}

test('portals respond in real seconds at 30–120 Hz, including slow and 4x running',()=>{
  for(const reverse of [true,false])for(const speed of [1.5,18,72]){
    const fast=run(120,reverse,false,speed)
    for(const fps of [30,60]){
      run(fps,reverse,false,speed).forEach(({y},i)=>close(y,fast[i*120/fps].y,.009))
    }
  }
})

test('the pupil recovers more slowly in darkness and reduced motion softens both transients',()=>{
  const lag=(reverse,reduced)=>{
    const track=run(60,reverse,reduced)
    close(track.at(-1).y,reverse?tunnel:open,.002)
    return Math.max(...track.map(s=>Math.abs(s.y-s.target)))
  }
  assert.ok(lag(true,false)>lag(false,false))
  for(const reverse of [true,false])assert.ok(lag(reverse,true)<lag(reverse,false)*.4)
})

test('pause, clock reversal, camera and settings redraws cannot advance or jump exposure',()=>{
  const eye=new Adaptation()
  eye.sample(tunnel,0,false)
  const a=eye.sample(open,30,false)
  assert.ok(a<tunnel&&a>open)
  close(eye.sample(open,30,false),a)
  close(eye.sample(open,40000,false),a)
  close(eye.sample(open,39999,false),a)
  close(eye.sample(open,undefined,false),a)
  close(eye.sample(open,80000,false),a)
  assert.ok(eye.sample(open,80016,false)<a)
  const night=metering('night',0,80,false)
  let last=a
  for(let i=1;i<=900;i++){
    const y=eye.sample(night,80016+i*16,false)
    assert.ok(Math.abs(y-last)<.012)
    last=y
  }
  close(last,night)
})
