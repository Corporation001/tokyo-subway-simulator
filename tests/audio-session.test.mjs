import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { startTripAudio, endTripAudio, setTripAudioEnabled } from '../src/audio-session.ts'
import { RailAudio } from '../src/audio.ts'

function replace(t,key,value) {
  const before = Object.getOwnPropertyDescriptor(globalThis,key)
  Object.defineProperty(globalThis,key,{configurable:true,value})
  t.after(() => before ? Object.defineProperty(globalThis,key,before) : Reflect.deleteProperty(globalThis,key))
}

function browser(t, initial = 'auto') {
  const log = []
  const session = new EventTarget(), doc = new EventTarget()
  session.state = 'inactive'
  Object.defineProperty(session,'type',{
    configurable:true, get:()=>initial, set:value=>{ log.push(value); initial = value },
  })
  class Context extends EventTarget {
    state = 'suspended'
    constructor() { super(); log.push('create') }
    change(state) { this.state = state; this.dispatchEvent(new Event('statechange')) }
    async resume() { log.push('resume'); this.change('running') }
    async close() { log.push('close'); this.change('closed') }
  }
  replace(t,'navigator',{audioSession:session})
  replace(t,'document',doc)
  replace(t,'AudioContext',Context)
  return {session,doc,log,Context}
}

// Model the browser's trusted input flag on this isolated EventTarget.
function input(doc,type,fields = {}) {
  const event = Object.assign(new Event(type),fields)
  Object.defineProperty(event,'isTrusted',{value:true})
  doc.dispatchEvent(event)
}

test('a direct link waits for a real key or tap without retrying on game frames', t => {
  const {doc,log,session} = browser(t)
  const ctx = startTripAudio(undefined,.74,{deferPlayback:true})
  for (let i=0;i<100;i++) setTripAudioEnabled(ctx,true)
  doc.dispatchEvent(new Event('click'))
  input(doc,'keydown',{repeat:true})
  assert.deepEqual(log,['create'])
  input(doc,'keydown',{code:'Space'})
  assert.deepEqual(log,['create','playback','resume'])
  input(doc,'pointerdown')
  input(doc,'pointerup')
  input(doc,'click')
  assert.equal(log.length,3)
  endTripAudio(ctx)
  assert.equal(session.type,'auto')
  for (const type of ['keydown','pointerdown','pointerup','touchend','click','visibilitychange']) {
    assert.equal(getEventListeners(doc,type).length,0,type)
  }
  assert.equal(getEventListeners(ctx,'statechange').length,0)
  assert.equal(getEventListeners(session,'statechange').length,0)
})

test('a pending or denied resume cannot swallow a valid touch release or undo it later', async t => {
  const {doc,session,Context} = browser(t)
  const ctx = new Context()
  const pending = Promise.withResolvers()
  let calls = 0
  ctx.resume = () => {
    calls++
    if (calls === 1) return pending.promise
    if (calls === 2) return Promise.reject(Error('requires touchend'))
    return Context.prototype.resume.call(ctx)
  }
  startTripAudio(ctx,.74,{deferPlayback:true})
  input(doc,'pointerdown',{pointerType:'touch'})
  input(doc,'pointerup',{pointerType:'touch'})
  await Promise.resolve()
  assert.equal(session.type,'auto')
  input(doc,'touchend')
  pending.reject(Error('early request failed'))
  await Promise.resolve()
  assert.equal(calls,3)
  assert.equal(ctx.state,'running')
  assert.equal(session.type,'playback')
  endTripAudio(ctx)
})

test('an already running direct trip stays running and interrupted output retries only on active input', t => {
  const {doc,log,session,Context} = browser(t,'ambient')
  const ctx = new Context()
  ctx.change('running')
  startTripAudio(ctx,.74,{deferPlayback:true})
  assert.deepEqual(log,['create'])
  input(doc,'click')
  assert.deepEqual(log,['create','playback'])
  for (const state of ['interrupted','suspended']) {
    ctx.change(state)
    doc.hidden = true
    input(doc,'keydown')
    doc.hidden = false
    for (let i=0;i<60;i++) setTripAudioEnabled(ctx,true)
    assert.equal(session.type,'ambient')
    assert.equal(ctx.state,state)
    input(doc,'pointerdown',{pointerType:'mouse'})
    assert.equal(ctx.state,'running')
    assert.equal(session.type,'playback')
  }
  setTripAudioEnabled(ctx,false)
  ctx.change('interrupted')
  input(doc,'touchend')
  assert.equal(ctx.state,'interrupted')
  endTripAudio(ctx)
  ctx.change('suspended')
  input(doc,'keydown')
  assert.equal(ctx.state,'suspended')
  assert.equal(session.type,'ambient')
})

function train(mode = 'ride') {
  return {
    course:{ halfTrain:48, lengthOfCar:16, nearest:()=>({d:0,half:55,side:1}),
      curvature:()=>0, tunnel:()=>true, line:{train:{count:6},accel:3.3,brake:3.5} },
    position:0, speed:0, mode, phase:'open', elapsed:0, doors:1, accel:0, current:{side:1}, notch:0,
  }
}

test('the first gesture keeps fresh manual feedback while suspended ride history is discarded', t => {
  const {doc,Context} = browser(t)
  const ctx = new Context()
  ctx.resume = () => new Promise(()=>{})
  startTripAudio(ctx,.74,{deferPlayback:true})
  const audio = new RailAudio(ctx,{})
  const messages = []
  audio.post = msg => messages.push(msg)
  const sim = train()
  for (let i=0;i<50;i++) {
    sim.elapsed = i
    audio.update(sim,'cab',false,.74,1)
    audio.event('close',sim)
  }
  assert.equal(messages.length,0)
  sim.mode = 'drive'
  audio.update(sim,'cab',false,.74,1)
  input(doc,'keydown',{code:'Space'})
  audio.event('close',sim)
  ctx.change('running')
  assert.deepEqual(messages.map(m=>m.type),['frame','event'])
  assert.equal(messages[0].at,49)
  assert.equal(messages[1].name,'close')

  const clock = t.mock.method(performance,'now',()=>0)
  ctx.change('interrupted')
  input(doc,'pointerdown',{pointerType:'mouse'})
  sim.notch = 1
  audio.notch(sim)
  clock.mock.mockImplementation(()=>500)
  input(doc,'keydown',{code:'KeyW'})
  sim.notch = 2
  audio.notch(sim)
  ctx.change('running')
  assert.deepEqual(messages.filter(m=>m.type==='notch').map(m=>m.notch),[2])
  ctx.change('suspended')
  audio.horn(true)
  audio.update(sim,'cab',true,.74,1)
  ctx.change('running')
  assert.equal(messages.some(m=>m.type==='horn' && m.held),false)
  audio.dispose()
  assert.equal(getEventListeners(ctx,'statechange').length,0)
  endTripAudio(ctx)
})

test('playback is requested before construction and is released for the map, mute and exit', t => {
  const {log,session} = browser(t,'ambient')
  const ctx = startTripAudio(undefined,.74)
  assert.deepEqual(log,['playback','create','resume'])
  const audio = new RailAudio(ctx,{})
  const sim = train()
  audio.update(sim,'cab',false,.3,1)
  audio.update(sim,'cab',true,.3,1)
  audio.update(sim,'cab',true,.3,1)
  audio.update(sim,'cab',false,.3,1)
  audio.update(sim,'cab',false,0,1)
  audio.update(sim,'cab',false,.8,1)
  audio.dispose()
  assert.equal(session.type,'ambient')
  endTripAudio(ctx)
  assert.deepEqual(log,['playback','create','resume','ambient','playback','ambient','playback','ambient','close'])
})

test('a muted start does not request playback, and a user can resume after an interruption', t => {
  const {log,doc,session} = browser(t)
  const ctx = startTripAudio(undefined,0)
  assert.deepEqual(log,['create'])
  setTripAudioEnabled(ctx,true)
  assert.deepEqual(log,['create','playback','resume'])
  ctx.change('interrupted')
  assert.equal(session.type,'auto')
  setTripAudioEnabled(ctx,false)
  setTripAudioEnabled(ctx,true)
  assert.deepEqual(log.slice(-2),['playback','resume'])
  session.state = 'interrupted'
  session.dispatchEvent(new Event('statechange'))
  assert.equal(session.type,'auto')
  session.state = 'active'
  session.dispatchEvent(new Event('statechange'))
  assert.equal(session.type,'playback')
  doc.hidden = true
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(session.type,'auto')
  setTripAudioEnabled(ctx,false)
  doc.hidden = false
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(session.type,'auto')
  endTripAudio(ctx)
  ctx.change('running')
  assert.equal(session.type,'auto')
})

test('another page component retains its own session choices', t => {
  const {session} = browser(t)
  for (const category of ['playback','play-and-record','transient','transient-solo']) {
    session.type = category
    const ctx = startTripAudio(undefined,1)
    assert.equal(session.type,category)
    endTripAudio(ctx)
    assert.equal(session.type,category)
  }
  session.type = 'auto'
  const ctx = startTripAudio(undefined,1)
  session.type = 'play-and-record'
  endTripAudio(ctx)
  assert.equal(session.type,'play-and-record')
})

test('an absent, restricted or inert session API still permits normal Web Audio', t => {
  const {session} = browser(t)
  const play = () => {
    const ctx = startTripAudio(undefined,.7)
    assert.equal(ctx.state,'running')
    endTripAudio(ctx)
  }
  navigator.audioSession = undefined
  play()
  navigator.audioSession = session
  const denied = () => { throw new Error('denied') }
  let attempts = 0
  Object.defineProperty(session,'type',{get:()=> 'auto',set:()=>{ attempts++ }})
  play()
  assert.equal(attempts,1)
  Object.defineProperty(session,'type',{set:denied})
  play()
  Object.defineProperty(navigator,'audioSession',{get:denied})
  play()
})

test('construction and resume errors restore the original mode, and late failures cannot affect a restart', async t => {
  const {session,Context} = browser(t)
  Object.defineProperty(globalThis,'AudioContext',{get:()=>{ throw Error('restricted') }})
  assert.equal(startTripAudio(undefined,.7),undefined)
  assert.equal(session.type,'auto')
  Object.defineProperty(globalThis,'AudioContext',{value:class { constructor() { throw Error('unavailable') } }})
  assert.equal(startTripAudio(undefined,.7),undefined)
  assert.equal(session.type,'auto')
  const ctx = new Context()
  ctx.resume = async () => { throw Error('blocked') }
  startTripAudio(ctx,.7)
  await Promise.resolve()
  assert.equal(session.type,'auto')
  const pending = Promise.withResolvers()
  ctx.resume = () => pending.promise
  startTripAudio(ctx,.7)
  ctx.resume = Context.prototype.resume
  assert.equal(startTripAudio(ctx,.7),ctx)
  pending.reject(Error('cancelled'))
  await Promise.resolve()
  assert.equal(session.type,'playback')
  endTripAudio(ctx)
  assert.equal(session.type,'auto')
})

test('bank and worklet load concurrently even with resume pending and transfer PCM once per ride', async t => {
  const {session,Context} = browser(t)
  const ctx = new Context()
  ctx.resume = () => new Promise(()=>{})
  startTripAudio(ctx,.74)
  const bank = Promise.withResolvers()
  const modules = [], transfers = []
  let pcm
  ctx.audioWorklet = { async addModule(path) { modules.push(path) } }
  replace(t,'fetch',async path => {
    if (path === '/audio/regions.json') return {ok:true, json:()=>({rate:24000})}
    assert.equal(path,'/audio/field.wav')
    return {ok:true, arrayBuffer:()=>bank.promise.then(()=>pcm)}
  })
  replace(t,'AudioWorkletNode',class {
    port = {
      postMessage(msg,transfer) {
        if (msg.type === 'bank') transfers.push(structuredClone(msg,{transfer}).pcm)
      },
      close() {},
    }
    connect() {}
    disconnect() {}
  })
  for (let i=0; i<2; i++) {
    if (i) {
      ctx.resume = Context.prototype.resume
      startTripAudio(ctx,.74)
    }
    const sound = new RailAudio(ctx,{train:{code:'G',length:16}})
    pcm = Uint8Array.of(0,7,127,255).buffer
    const ready = sound.init()
    assert.equal(sound.init(),ready)
    assert.deepEqual(modules,['/audio/rail.js'])
    assert.equal(sound.ready,false)
    bank.resolve()
    await ready
    assert.equal(sound.ready,true)
    assert.equal(ctx.state,i ? 'running' : 'suspended')
    assert.equal(pcm.byteLength,0)
    assert.equal(transfers.length,i+1)
    assert.deepEqual([...new Uint8Array(transfers[i])],[0,7,127,255])
    sound.dispose()
    assert.equal(session.type,'auto')
  }
  endTripAudio(ctx)
})

test('a missing audio bank does not pin playback or fail the trip', async t => {
  const {session} = browser(t)
  t.mock.method(console,'warn',()=>{})
  replace(t,'fetch',async ()=>({ok:false,status:404}))
  const ctx = startTripAudio(undefined,.74)
  const audio = new RailAudio(ctx,{})
  await audio.init()
  assert.equal(audio.ready,false)
  assert.equal(session.type,'auto')
  endTripAudio(ctx)
})
