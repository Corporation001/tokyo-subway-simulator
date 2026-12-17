import { test } from 'node:test'
import assert from 'node:assert/strict'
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

test('playback is requested before construction and is released for the map, mute and exit', t => {
  const {log,session} = browser(t,'ambient')
  const ctx = startTripAudio(undefined,.74)
  assert.deepEqual(log,['playback','create','resume'])
  const audio = new RailAudio(ctx,{})
  const sim = {
    course:{ halfTrain:48, lengthOfCar:16, nearest:()=>({d:0,half:55,side:1}),
      curvature:()=>0, tunnel:()=>true, line:{train:{count:6},accel:3.3,brake:3.5} },
    position:0, speed:0, mode:'ride', phase:'open', elapsed:0, doors:1, accel:0,
  }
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

test('bank and worklet load concurrently, transferring the original PCM buffer once per ride', async t => {
  const {session} = browser(t)
  const ctx = startTripAudio(undefined,.74)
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
    if (i) startTripAudio(ctx,.74)
    const sound = new RailAudio(ctx,{train:{code:'G',length:16}})
    pcm = Uint8Array.of(0,7,127,255).buffer
    const ready = sound.init()
    assert.equal(sound.init(),ready)
    assert.deepEqual(modules,['/audio/rail.js'])
    assert.equal(sound.ready,false)
    bank.resolve()
    await ready
    assert.equal(sound.ready,true)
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
