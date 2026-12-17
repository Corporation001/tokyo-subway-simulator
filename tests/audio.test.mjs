import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { RailAudio, acousticFrame } from '../src/audio.ts'
import { branches, networkFrom } from '../src/lines.ts'
import { Course } from '../src/course.ts'
import { Simulation } from '../src/simulation.ts'
import { mixer, ride } from '../scripts/audio/render.mjs'

const rms = x => Math.sqrt(x.reduce((a,b) => a + b*b, 0) / x.length)
function tone(signal, hz, freq) {
  let re = 0, im = 0
  for (let i = 0; i < signal.length; i++) {
    re += signal[i] * Math.cos(2*Math.PI*freq*i/hz)
    im += signal[i] * Math.sin(2*Math.PI*freq*i/hz)
  }
  return 2 * Math.hypot(re, im) / signal.length
}

// Test real PCM output from 128-frame processing blocks. Control updates are
// deliberately much less frequent to mimic the browser's UI timing.
function run(engine, seconds, settings = {}) {
  const hz = engine.rate
  const length = Math.floor(hz * seconds)
  const l = new Float32Array(length), r = new Float32Array(length)
  let t = 0
  for (let i = 0; i < length; i += 128) {
    if (i / hz >= t) {
      const at = i / hz
      const opts = typeof settings === 'function' ? settings(at) : settings
      const speed = opts.speed ?? 10
      engine.receive({
        type:'frame', at, rate:1, paused:false, volume:1, camera:'passenger',
        speed, power:.7, brake:0, station:0, tunnel:1, curve:0, doors:0,
        side:1, position:at*speed, half:48, earOffset:0, passing:Infinity,
        drive:false, notch:0, clearance:120, ...opts,
      })
      t += .04
    }
    engine.render(l,r,i,Math.min(128,length-i))
  }
  return { l,r,hz }
}

test('all loops and cues fit inside the distributed PCM16 stereo bank', () => {
  const read = name => readFileSync(new URL('../public/audio/' + name, import.meta.url))
  const index = JSON.parse(read('regions.json'))
  const bank = read('field.wav')
  assert.equal(bank.toString('ascii',0,4), 'RIFF')
  assert.equal(bank.readUInt16LE(22), 2)
  assert.equal(bank.readUInt16LE(34), 16)
  assert.equal(bank.readUInt32LE(24), index.rate)
  let previous = -1
  for (const [start, frames] of Object.values(index.regions)) {
    assert.ok(start > previous && frames > 0)
    previous = start + frames
    assert.ok(previous * 4 + 44 <= bank.length)
  }
  assert.equal(Object.keys(index.regions).length, 23)
})

test('finite, bounded, non-mono audio for all lines and the branch', () => {
  for (const [i, code] of branches.entries()) {
    const engine = mixer(code, [44100,48000,96000][i%3])
    const { l,r } = run(engine,.48, {
      speed:18, curve:.006, passing:0, camera:['passenger','window','cab','exterior','front'][i%5],
    })
    assert.ok(l.every(x => Math.abs(x) <= .931), code)
    assert.ok(r.every(x => Math.abs(x) <= .931), code)
    assert.ok(rms(l) > .025 && rms(r) > .025, code)
    assert.ok(rms(l.map((value, j) => value-r[j])) > .008, code)
  }
})

test('traction frequency rises with speed, and coasting reduces the powered order', () => {
  const hz = 48000
  for (const speed of [5.25, 11.5]) {
    const f = 2 * 3 * 7.79 * speed / (Math.PI * .82)
    const powered = run(mixer('G',hz),1.4,{speed,power:1}).l.subarray(hz*.4)
    const coast = run(mixer('G',hz),1.4,{speed,power:0}).l.subarray(hz*.4)
    assert.ok(tone(powered, hz, f) > 2 * tone(coast, hz, f))
    assert.ok(tone(powered, hz, f) > 2 * tone(powered, hz, f + 11))
  }
})

test('joint impulses are triggered by axles crossing seams, not a metronome', () => {
  function impacts(speed) {
    const engine = mixer('H',24000)
    let count = 0
    const play = engine.play.bind(engine)
    engine.play = (name,...args) => {
      if (name.startsWith('seam')) count++
      play(name,...args)
    }
    run(engine,5,{speed})
    return count
  }
  assert.equal(impacts(0), 0)
  assert.ok(impacts(17) >= impacts(7)*2)
})

function parkedTrain() {
  return {
    course:{
      halfTrain:48, lengthOfCar:16, nearest:() => ({ d:130, half:54, side:1 }),
      curvature:()=>0, tunnel:d=>d>130, line:{ train:{ count:6, doors:[-5,0,5] }, accel:3.3, brake:3.5 },
    },
    position:100, speed:0, phase:'open', mode:'ride', doors:1, elapsed:0, notch:0, accel:0,
  }
}

test('brake assist cuts traction sound without moving the driver’s handle', () => {
  const read = file => JSON.parse(readFileSync(new URL('../public/data/'+file+'.json',import.meta.url),'utf8'))
  const line = networkFrom(read('rail')).G
  const sim = new Simulation(new Course(line,1,read('courses')),{line,dir:1,start:8},'drive')
  sim.driverAssist = true
  sim.useDoor()
  sim.step(4)
  sim.setNotch(5)
  let full = 0, limited = 0, braking = 0
  while (sim.phase === 'driving' && sim.elapsed < 150) {
    sim.step(.05)
    if (sim.phase !== 'driving') break
    const f = acousticFrame(sim,'cab',false,.74,1)
    assert.equal(sim.notch,5)
    if (f.power === 1) full++
    if (f.speed > 14 && !sim.autoBraking && f.power < .5) limited++
    if (sim.autoBraking && f.brake > .05) {
      assert.equal(f.power,0)
      braking++
    }
  }
  assert.ok(full && limited && braking)
  assert.equal(sim.phase,'stopped')
})

test('listener changes cars and the opposing train reaches the lead car first', () => {
  const sim = parkedTrain()
  const front = acousticFrame(sim,'window',false,.74,1,0,68)
  const last = acousticFrame(sim,'window',false,.74,1,5,68)
  assert.equal(front.position - last.position, 80)
  assert.equal(front.tunnel,1)
  assert.equal(last.tunnel,0)
  const a = mixer('G',48000), b = mixer('G',48000)
  for (const [engine, state] of [[a,front],[b,last]]) {
    run(engine,.25, at => ({ ...state, at, passing:68-at*18 }))
  }
  assert.ok(a.crossLevel > .4 && b.crossLevel < .1)
})

test('manual notch commands are sent between frames, including with doors locked', () => {
  const sim = { ...parkedTrain(), mode:'drive', phase:'closed', doors:0 }
  const ctx = { state:'running' }
  const audio = new RailAudio(ctx, {})
  const commands = []
  audio.post = msg => { if (msg.type === 'notch') commands.push(msg.notch) }
  audio.notch(sim)
  audio.update(sim,'cab',false,.74,1)
  for (const n of [-1,-2,0]) {
    sim.notch = n
    audio.notch(sim)
  }
  sim.mode = 'ride'
  audio.notch(sim)
  sim.mode = 'drive'
  audio.update(sim,'cab',true,.74,1)
  audio.notch(sim)
  audio.update(sim,'cab',false,0,1)
  audio.notch(sim)
  audio.update(sim,'cab',false,.74,1)
  ctx.state = 'suspended'
  audio.notch(sim)
  audio.dispose()
  audio.notch(sim)
  assert.deepEqual(commands,[-1,-2,0])
})

// Subtract an identical stationary train to isolate the click from the fans.
const idle = { speed:0, power:0, tunnel:0, camera:'cab' }
function clickTrack(notches, settings = {}, hz = 48000) {
  const engine = mixer('G',hz)
  const state = { ...idle, ...settings }
  run(engine,.12,state)
  for (const notch of notches) engine.receive({ type:'notch', notch })
  return run(engine,.18,state).l
}

test('short, volume-controlled detent clicks use real time and never retrigger from a frame', () => {
  const baseline = clickTrack([])
  const click = clickTrack([2])
  const difference = (a,b) => a.map((x,i) => x-b[i])
  const early = x => rms(x.subarray(0,48000*.04))
  const delta = difference(click,baseline)
  assert.ok(early(delta) > .05)
  assert.ok(rms(delta.subarray(48000*.08)) < .004)
  for (const rate of [2,4]) assert.deepEqual(clickTrack([2],{ rate }),click)
  const half = difference(clickTrack([2],{volume:.5}),clickTrack([],{volume:.5}))
  assert.ok(Math.abs(early(half) / early(delta) - .5) < .01)
  for (const camera of ['passenger','window','exterior','front']) {
    const strength = early(difference(clickTrack([2],{camera}),clickTrack([],{camera})))
    assert.ok(strength > .02 && strength < early(delta),camera)
  }
  const engine = mixer('G',48000)
  run(engine,.12,idle)
  assert.deepEqual(run(engine,.18, t => ({ ...idle, drive:true, notch:t<.08 ? 2 : -9 })).l,baseline)
})

test('fast sweeps are bounded, preserve train cues and leave no pending clicks after mute or pause', () => {
  const sweep = Array.from({length:15},(_,i)=>i-9)
  for (const hz of [44100,48000,96000]) {
    const burst = clickTrack(sweep,{},hz)
    assert.ok(burst.every(x => Math.abs(x) < .7))
    assert.ok(rms(burst.subarray(hz*.045,hz*.065)) > .05)
    assert.ok(rms(burst.subarray(hz*.12)) < .04)
  }
  for (const stop of [{paused:true},{volume:0}]) {
    const engine = mixer('G',48000), reference = mixer('G',48000)
    for (const e of [engine,reference]) {
      run(e,.12,idle)
      e.receive({ type:'event',name:'close',side:1,at:0 })
    }
    // More inputs than the train's entire sound pool should not evict the chime.
    for (let i = 0; i < 60; i++) engine.receive({ type:'notch', notch:sweep[i % sweep.length] })
    for (const e of [engine,reference]) run(e,.01,{ ...idle,...stop })
    engine.receive({ type:'notch',notch:5 })
    assert.deepEqual(run(engine,.2,idle).l,run(reference,.2,idle).l)
  }
})

test('only a live manual driver can start the horn, and releases survive context suspension', () => {
  const sim = parkedTrain(), ctx = { state:'running' }
  const audio = new RailAudio(ctx,{})
  const commands = []
  audio.post = msg => { if (msg.type === 'horn') commands.push(msg.held) }
  audio.horn(true)
  audio.update(sim,'cab',false,.74,1)
  audio.horn(true)
  sim.mode = 'drive'
  audio.update(sim,'cab',true,.74,1)
  audio.horn(true)
  audio.update(sim,'cab',false,0,1)
  audio.horn(true)
  audio.update(sim,'cab',false,.74,1)
  audio.horn(true)
  ctx.state = 'suspended'
  audio.horn(false)
  audio.horn(true)
  audio.dispose()
  audio.horn(true)
  assert.deepEqual(commands,[true,false])
})

// The same train without the horn must null exactly once the horn has stopped.
function hornTrack(hold, settings = {}, interrupt = {}, hz = 48000) {
  const state = { ...idle, manual:true, tunnel:1, earOffset:46.4, ...settings }
  function render(withHorn) {
    const engine = mixer('G',hz)
    run(engine,.08,state)
    if (withHorn) engine.receive({ type:'horn', held:true })
    return run(engine,1.2,t => {
      if (withHorn && t >= hold) {
        engine.receive({ type:'horn', held:false })
        withHorn = false
      }
      return t >= .24 && t < .4 ? { ...state,...interrupt } : state
    })
  }
  const a = render(true), b = render(false)
  assert.ok(a.l.every(x => Math.abs(x) <= .931) && a.r.every(x => Math.abs(x) <= .931))
  const signal = a.l.map((x,i) => x-b.l[i])
  return { signal, level:(start,end) => rms(signal.subarray(hz*start,hz*end)) }
}

test('a tap within one block sounds, a hold sustains, and both follow real time and volume', () => {
  for (const hz of [44100,48000,96000]) {
    const tap = hornTrack(0,{},{},hz)
    assert.ok(tap.level(0,.004) < .025 && tap.level(.04,.09) > .06)
    assert.ok(tap.level(.13,.18) > .01 && tap.level(.5,.7) < .003)
    assert.equal(tap.level(1,1.2),0)
  }
  const hold = hornTrack(.52)
  assert.ok(hold.level(.25,.5) > .08 && hold.level(.58,.62) > .01)
  for (const rate of [2,4]) assert.deepEqual(hornTrack(.52,{rate}).signal,hold.signal)
  const half = hornTrack(.52,{volume:.5})
  assert.ok(Math.abs(half.level(.25,.5) / hold.level(.25,.5) - .5) < .01)
})

test('horn reflections follow the tunnel and the leading car is louder than the rear', () => {
  const cab = hornTrack(.52)
  const surface = hornTrack(.52,{tunnel:0})
  assert.ok(cab.level(.72,.86) > 3*surface.level(.72,.86))
  const front = hornTrack(.52,{camera:'front'})
  const first = hornTrack(.52,{camera:'passenger',earOffset:40})
  const last = hornTrack(.52,{camera:'passenger',earOffset:-40})
  assert.ok(front.level(.25,.5) > cab.level(.25,.5))
  assert.ok(cab.level(.25,.5) > first.level(.25,.5))
  assert.ok(first.level(.25,.5) > 1.5*last.level(.25,.5))
})

test('mute, pause, map, camera and mode changes cancel the horn and its echo without a keyup', () => {
  for (const stop of [{volume:0},{paused:true},{camera:'window'},{manual:false}]) {
    const horn = hornTrack(Infinity,{},stop)
    assert.ok(horn.level(.12,.2) > .08)
    assert.equal(horn.level(.27,1.2),0)
  }
})

test('silent pause, mute, resume and release, including no AudioContext', async () => {
  const engine = mixer('T',44100)
  const { l, hz } = run(engine, 1.4, t => ({
    paused:t>.28 && t<.66, volume:t>.88 && t<1.15 ? 0 : .7,
  }))
  assert.ok(rms(l.subarray(hz*.1,hz*.26)) > .01)
  assert.equal(rms(l.subarray(hz*.49,hz*.64)),0)
  assert.equal(rms(l.subarray(hz*1.05,hz*1.15)),0)
  assert.ok(rms(l.subarray(hz*1.25)) > .01)
  engine.receive({ type:'dispose' })
  assert.equal(rms(run(engine,.14).l),0)
  const audio = new RailAudio(undefined, {})
  await audio.init()
  audio.dispose()
  audio.dispose()
  assert.equal(audio.ready,false)
})

test('door cue timing and stop sequence follow the driving simulation at 4×', () => {
  const { l,r,hz,events } = ride({ code:'G', station:8, camera:'cab', rate:4, hz:24000, seconds:36 })
  const event = Object.fromEntries(events)
  assert.ok(Math.abs(event.lock - event.close - .9) < .04)
  assert.ok(event.lock < event.depart && event.depart < event.approach && event.approach < event.arrival)
  assert.ok(Math.abs(event.opened - event.unlock - .525) < .04)
  const loudness = (a,b) => rms(l.subarray(a*hz,b*hz)) + rms(r.subarray(a*hz,b*hz))
  assert.ok(loudness(event.close+.05,event.close+.41) > loudness(.4,1))
  assert.ok(loudness(event.arrival-1,event.arrival-.01) > .035)
})

function doorCycle(course, rate, reverse) {
  const hz = 24000
  const sim = new Simulation(course,{line:course.line,dir:1,start:8},'drive')
  const engine = mixer('G',hz), audio = new RailAudio({state:'running'},course.line)
  const events = [], cues = []
  const l = new Float32Array(128), r = new Float32Array(128)
  audio.post = msg => engine.receive(msg)
  sim.events = name => {
    events.push({ name, at:sim.elapsed, doors:sim.doors })
    audio.event(name,sim)
  }
  let movement, contact, reclosed
  audio.update(sim,'passenger',false,.74,rate)
  sim.useDoor()
  for (let i=0; i<10*hz/rate; i+=128) {
    if (events.length === 1 && sim.elapsed >= reverse) sim.useDoor()
    if (events.length === 2 && sim.doors > events[1].doors) {
      movement ??= sim.elapsed
      if (sim.doors === 1) contact ??= sim.elapsed
    }
    if (events.length === 3 && sim.elapsed > Math.max(4,events[2].at+.35)) sim.useDoor()
    if (events.length === 4 && sim.doors === 0) reclosed ??= sim.elapsed
    if (i % 1024 === 0) audio.update(sim,'passenger',false,.74,rate)
    engine.render(l,r)
    // Observe actual sample starts, including trimmed strikes, not just reservations.
    for (const v of engine.voices) {
      if (!v.door || !v.frames || !v.cursor) continue
      if (events.length >= 2) assert.ok(v.begin >= events[1].at, 'stale closing sound')
      if (v.cursor > 128*engine.ratio*v.pitch + .001) continue
      const [key] = Object.entries(engine.regions).find(([, [start,n]]) => v.start >= start && v.start < start+n)
      cues.push({key, at:sim.elapsed})
    }
    sim.step(128*rate/hz)
  }
  audio.dispose()
  return { events,cues,movement,contact,reclosed,hz }
}

test('reopening cancels closing cues and follows actual travel through a fresh close and lock', () => {
  const read = name => JSON.parse(readFileSync(new URL('../public/data/'+name+'.json',import.meta.url)))
  const course = new Course(networkFrom(read('rail')).G,1,read('courses'))
  for (const rate of [1,2,4]) for (const reverse of [.4,1.65,2.43,3.27,3.48]) {
    const { events,cues,movement,contact,reclosed,hz } = doorCycle(course,rate,reverse)
    const synced = (cue,t) => assert.ok(Math.abs(cue.at-t)/rate <= 128/hz + 1e-6, cue.key+' at '+rate+'x')
    assert.deepEqual(events.map(e=>e.name),['close','reopen','opened','close','lock'])
    const [,reopen,opened,close,lock] = events
    const back = cues.filter(c=>c.at>=reopen.at && c.at<close.at)
    if (reopen.doors === 1) assert.deepEqual(back,[])
    else {
      assert.deepEqual(back.map(c=>c.key),['slide','open','open','relay'])
      synced(back[0],movement)
      synced(back[1],contact)
      synced(back[3],opened.at)
    }
    const fresh = cues.filter(c=>c.at>=close.at)
    assert.equal(fresh.filter(c=>c.key==='chime').length,rate===4 ? 1 : 2)
    synced(fresh.find(c=>c.key==='shut'),reclosed)
    synced(fresh.find(c=>c.key==='latch'),lock.at)
  }
})
