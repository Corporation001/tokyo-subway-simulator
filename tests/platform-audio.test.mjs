import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RailAudio } from '../src/audio.ts'
import { mixer } from '../scripts/audio/render.mjs'

const train = { dir:1, center:0, track:3, half:48, speed:20, acceleration:0, doors:0, through:true, horn:false }
const platform = { type:'platform', at:0, ear:0, facing:0, lateral:0, tunnel:false, trains:[train],
  paused:false, volume:1, rate:1 }
const rms = x => Math.sqrt(x.reduce((a,b) => a + b*b, 0) / x.length)
const minus = (a,b) => a.map((x,i) => x-b[i])

// Feed the production mixer at 25 fps. Keep the two track clocks independent
// of array order and render real samples, including the station reflections.
function record(engine, seconds, state = {}) {
  const n = Math.round(engine.rate * seconds)
  const l = new Float32Array(n), r = new Float32Array(n)
  let next = 0
  for (let i=0; i<n; i+=128) {
    const t = i / engine.rate
    if (t >= next) {
      const frame = typeof state === 'function' ? state(t) : state
      engine.receive({ ...platform, at:t, ...frame })
      next += .04
    }
    engine.render(l,r,i,Math.min(128,n-i))
  }
  return { l,r }
}

test('platform field stays audible without a train and locates passing cars relative to the listener', () => {
  const take = overrides => record(mixer('G',48000),.5,overrides)
  const open = take({ trains:[] })
  const underground = take({ trains:[], tunnel:true })
  assert.ok(rms(open.l) > .004 && rms(minus(open.l,underground.l)) > .01)
  const near = take({})
  const far = take({ ear:135 })
  const behind = take({ facing:Math.PI })
  const across = take({ lateral:6 })
  assert.ok(rms(near.r) > 3*rms(far.r))
  assert.ok(rms(near.r) > 1.7*rms(near.l))
  for (const audio of [behind,across]) assert.ok(rms(audio.l) > 1.7*rms(audio.r))
  const half = take({ volume:.5 })
  assert.ok(Math.abs(rms(half.r) / rms(near.r) - .5) < .01)
})

test('a passing horn follows the leading cab, shifts in pitch and reverberates underground', () => {
  const hz = 48000
  function isolated(start,tunnel = false, dir = 1) {
    const take = held => record(mixer('G',hz),1,t => ({
      tunnel, facing:Math.PI/2,
      trains:[{ ...train, dir, center:dir*(start + 20*t - train.half), horn:held && t < .48 }],
    }))
    const loud = take(true), quiet = take(false)
    return [minus(loud.l,quiet.l),minus(loud.r,quiet.r)]
  }
  const tone = (signal, freq) => {
    let a = 0, b = 0
    for (let i = Math.round(hz*.17); i < hz*.45; i++) {
      a += signal[i]*Math.cos(2*Math.PI*freq*i/hz)
      b += signal[i]*Math.sin(2*Math.PI*freq*i/hz)
    }
    return Math.hypot(a,b)
  }
  const [left,right] = isolated(-24)
  const [departing] = isolated(12)
  assert.ok(rms(right) > 2*rms(left))
  assert.ok(tone(right,245) > 3*tone(right,218))
  assert.ok(tone(departing,218) > 3*tone(departing,245))
  const [opposite,other] = isolated(-24,false,-1)
  assert.ok(rms(opposite) > 2*rms(other))
  const [,tube] = isolated(-24,true)
  assert.ok(rms(tube.subarray(hz*.73)) > 3*rms(right.subarray(hz*.73)))
})

test('the approach horn carries to the far end of a ten-car platform and fades with distance', () => {
  const pass = (ear,horn) => record(mixer('T',48000),.7,t => ({
    ear, facing:Math.PI/2, tunnel:true, volume:.74,
    trains:[{ ...train, center:-231+20*t, half:100, horn }],
  })).r
  const quiet = pass(100,false)
  const far = rms(minus(pass(100,true),quiet))
  const near = rms(minus(pass(-100,true),pass(-100,false)))
  assert.ok(far > rms(quiet))
  assert.ok(near > far*2)
})

test('both trains share the PCM bank, with independent door timing and track positions', () => {
  const ctx = { state:'running' }
  for (const rate of [1,2,4]) {
    const m = mixer('G',24000)
    const a = new RailAudio(ctx,{})
    a.post = msg => m.receive(msg)
    const parked = { ...train, speed:0, through:false, doors:1 }
    const frame = { ...platform, trains:[parked,{...parked,dir:-1,track:-3}] }
    a.updatePlatform(frame,false,.74,rate)
    assert.equal(m.tracks[1].samples.buffer,m.samples.buffer)
    assert.equal(m.tracks[-1].samples.buffer,m.samples.buffer)
    for (const dir of [1,-1]) a.platformEvent('close',frame,dir)
    a.platformEvent('reopen',frame,-1)
    const pending = (dir,name) => m.tracks[dir].voices.filter(v=>v.frames && v.start === m.regions[name][0])
    assert.equal(pending(1,'chime').length,rate===4 ? 1 : 2)
    assert.equal(pending(-1,'chime').length,0)
    const [slide] = pending(1,'slide')
    assert.equal(pending(-1,'slide').length,0)
    const l = new Float32Array(128), r = new Float32Array(128)
    for (let i=0; i<24000*1.6/rate; i+=128) {
      const at = i/24000*rate
      a.updatePlatform({ ...frame, at, trains:frame.trains.toReversed() },false,.74,rate)
      m.render(l,r)
      if (slide.cursor) {
        assert.ok(at >= 1.48 && at-1.48 < rate*128/24000)
        break
      }
    }
    assert.ok(slide.cursor)
    a.dispose()
  }
})

test('two passing trains stay bounded, mute, pause, resume and release at device rates', () => {
  for (const hz of [44100,48000,96000]) {
    const m = mixer('E',hz)
    const state = { tunnel:true, trains:[{...train,center:-48,horn:true},{...train,dir:-1,track:-3,center:48,horn:true}] }
    const {l,r} = record(m,.36,state)
    for (const signal of [l,r]) {
      assert.ok(signal.every(v=>Math.abs(v)<=.931))
      assert.ok(rms(signal) > .06)
    }
    for (const change of [{paused:true},{volume:0}]) {
      const silent = record(m,.3,{...state,...change,at:.36})
      assert.ok(silent.r.subarray(hz*.15).every(x=>x===0))
      assert.ok(!m.tracks[1].horn.active && !m.tracks[-1].horn.active)
      assert.ok(rms(record(m,.3,{...state,at:.36}).l) > .06)
    }
    m.receive({type:'dispose'})
    assert.ok(record(m,.1,state).l.every(x=>x===0))
  }
})

test('interruptions, boarding and alighting discard stale events and horn tails', () => {
  const ctx = new EventTarget()
  ctx.state = 'running'
  const audio = new RailAudio(ctx,{})
  const m = mixer('G',48000)
  audio.post = msg=>m.receive(msg)
  const frame = { ...platform, trains:[{ ...train, horn:true }] }
  audio.updatePlatform(frame,false,1,1)
  audio.platformEvent('close',frame,1)
  const l = new Float32Array(2048), r = new Float32Array(2048)
  m.render(l,r)
  assert.ok(m.tracks[1].horn.active)
  ctx.state = 'interrupted'
  audio.platformEvent('close',frame,1)
  audio.updatePlatform({ ...frame, at:8, trains:[train] },false,1,1)
  ctx.state = 'running'
  ctx.dispatchEvent(new Event('statechange'))
  assert.equal(m.goal.at,8)
  assert.ok(m.tracks[1].voices.every(v=>!v.frames) && !m.tracks[1].horn.active)
  assert.ok(m.space.a.every(x=>x===0) && m.space.c.every(x=>x===0))
  const sim = {
    course:{ halfTrain:48, lengthOfCar:16, nearest:()=>({ d:0, half:54, side:1 }),
      curvature:()=>0, tunnel:()=>true, line:{ train:{ count:6 }, accel:3.3, brake:3.5 } },
    position:0, speed:0, phase:'open', mode:'drive', doors:1, elapsed:0, notch:0, accel:0,
  }
  audio.update(sim,'cab',false,.74,1)
  assert.equal(m.tracks,null)
  audio.horn(true)
  audio.notch(sim)
  m.render(l,r,0,128)
  assert.ok(m.horn.active)
  audio.updatePlatform(platform,false,.74,1)
  assert.ok(!m.horn.active && m.detents.every(v=>!v.frames))
  audio.dispose()
})
