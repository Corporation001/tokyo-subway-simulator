import type { Line } from './lines.ts'
import type { Simulation, EventName } from './simulation.ts'
import { releaseTripAudio, setTripAudioEnabled } from './audio-session.ts'

type Listener = 'cab' | 'passenger' | 'window' | 'exterior' | 'front'
// Metres in the platform's coordinates. Positive longitudinal points along
// the selected service, positive lateral to its right. Yaw is in radians.
export type PlatformTrainSound = {
  dir:1|-1; center:number; track:number; half:number; speed:number; acceleration:number
  doors:number; through:boolean; horn:boolean
}
export type PlatformSound = {
  at:number; tunnel:boolean; ear:number; facing:number; lateral:number; trains:PlatformTrainSound[]
}
type Frame = ReturnType<typeof acousticFrame> | PlatformSound & {
  type:'platform'; manual:false; camera:'platform'; paused:boolean; volume:number; rate:number
}
type Cue = { type:'event'; name:EventName; at:number; side:number; doors:number; dir?:1|-1 }
  | { type:'notch'; notch:number } | { type:'horn'; held:boolean }
type Command = Frame | Cue | { type:'dispose' }
type Fallback = {
  receive:(command:Command)=>void
  render:(left:Float32Array, right:Float32Array, offset:number, size:number)=>void
}

// The simulation tracks the centre of the whole formation. Position acoustic
// changes at the selected car, particularly when passing a tunnel portal.
export function acousticFrame(sim:Simulation, camera:Listener, paused:boolean, volume:number, rate:number,
  car = 0, passing = Infinity) {
  const { course } = sim
  const index = Math.max(0, Math.min(car, (course.line.train.count ?? 1)-1))
  const centre = sim.position + course.halfTrain - course.lengthOfCar * (index+.5)
  const ear = centre + (camera === 'cab' || camera === 'front' ? course.lengthOfCar * .4
    : camera === 'window' ? -(course.line.train.doors.at(-1) ?? 0) : 0)
  const nearest = course.nearest(ear)
  const clearance = Math.abs(ear - nearest.d) - nearest.half
  const station = Math.max(0, Math.min(1, (25 - clearance) / 36))
  const curve = (course.curvature(centre - 5) + 2 * course.curvature(centre) + course.curvature(centre + 5)) * .25
  const drive = sim.phase === 'driving' && sim.mode === 'drive'
  const available = sim.driverAssist ? sim.powerLimit : 1
  const traction = Math.max(0, drive ? Math.min(available, sim.notch / 5) : sim.accel * 3.6 / course.line.accel)
  const braking = Math.max(0, drive ? -sim.notch / 8 : -sim.accel * 3.6 / course.line.brake)
  return {
    type:'frame' as const, at:sim.elapsed, speed:sim.speed, position:centre, camera,
    half:course.halfTrain, earOffset:ear - sim.position, passing,
    rate, paused, volume, station, clearance, tunnel:Number(course.tunnel(ear)), curve,
    power:Math.min(1, traction), brake:Math.min(1.3, Math.max(braking, sim.autoBraking ? -sim.accel : 0)),
    side:nearest.side, doors:sim.doors, manual:sim.mode === 'drive',
  }
}

const workletModules = new WeakMap<BaseAudioContext, Promise<void>>()
const moduleUrl = '/audio/rail.js'

// Start compilation while the original PCM16 bank is in flight. Only the
// module is reusable across trips. The bank is transferred to its own node.
async function prepareWorklet(ctx:AudioContext, signal:AbortSignal) {
  try {
    if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') return false
    let loaded = workletModules.get(ctx)
    if (!loaded) {
      loaded = ctx.audioWorklet.addModule(moduleUrl)
      workletModules.set(ctx,loaded)
    }
    await loaded
    return true
  } catch (error) {
    workletModules.delete(ctx)
    if (!signal.aborted) console.warn('AudioWorklet を使用できないため互換モードに切り替えます', error)
    return false
  }
}

/** One mixer per ride. Context ownership remains with the game. */
export class RailAudio {
  private ctx?:AudioContext
  private line:Line
  private connected?:AudioWorkletNode | ScriptProcessorNode
  private post?: (msg:Command)=>void
  private readonly abort = new AbortController()
  private pending?:Promise<void>
  private latest?:Frame
  private framePending = false
  private cues:{ msg:Cue; expires:number }[]=[]

  constructor(context:AudioContext | undefined, line:Line) {
    this.ctx = context
    this.line = line
    context?.addEventListener?.('statechange',()=>this.flush(),{signal:this.abort.signal})
  }
  get ready() { return !!this.connected }
  init():Promise<void> {
    return this.pending ??= this.start().catch(error => {
      if (this.abort.signal.aborted) return
      console.warn('列車の音声を初期化できませんでした', error)
      this.dispose()
    })
  }
  private async start() {
    const ctx = this.ctx
    if (!ctx || this.abort.signal.aborted || ctx.state === 'closed') return
    const signal = this.abort.signal
    const load = async (file:string) => {
      const response = await fetch('/audio/' + file, { signal })
      if (!response.ok) throw Error(file + ' HTTP ' + response.status)
      return response
    }
    const [index, pcm, worklet] = await Promise.all([
      load('regions.json').then(r=>r.json()), load('field.wav').then(r=>r.arrayBuffer()),
      prepareWorklet(ctx,signal),
    ])
    if (signal.aborted) return
    const { code, length } = this.line.train
    const config = { code, length, index, pcm }
    if (worklet) {
      try {
        const node = new AudioWorkletNode(ctx, 'tokyo-rail', {
          numberOfInputs:0, numberOfOutputs:1, outputChannelCount:[2],
          processorOptions:{ code, length },
        })
        node.port.postMessage({ type:'bank', index, pcm }, [pcm])
        this.connected = node
        this.post = msg => node.port.postMessage(msg)
      } catch (error) {
        if (signal.aborted) return
        console.warn('AudioWorklet を使用できないため互換モードに切り替えます', error)
      }
    }
    if (!this.connected) {
      // For browsers without AudioWorklet, run exactly the same DSP at a
      // larger buffer size. No alternate set of sounds or third-party URL.
      const { RailMixer } = await import(/* @vite-ignore */ moduleUrl)
      if (signal.aborted) return
      const engine:Fallback = new RailMixer(ctx.sampleRate, config)
      const node = ctx.createScriptProcessor(2048, 0, 2)
      node.onaudioprocess = event => {
        const left = event.outputBuffer.getChannelData(0), right = event.outputBuffer.getChannelData(1)
        for (let i = 0; i < left.length; i += 128) engine.render(left, right, i, 128)
      }
      this.connected = node
      this.post = msg => engine.receive(msg)
    }
    this.flush()
    this.connected.connect(ctx.destination)
  }
  private flush() {
    if (!this.post || this.ctx?.state !== 'running') return
    // A suspended worklet needs the current train, not the whole trip history.
    if (this.framePending && this.latest) {
      this.post(this.latest)
      this.framePending = false
    }
    if (!this.cues.length) return
    const now = performance.now()
    for (const cue of this.cues) if (cue.expires >= now) this.post(cue.msg)
    this.cues.length = 0
  }
  private cue(msg:Cue) {
    if (!this.ctx || this.abort.signal.aborted) return
    if (this.ctx.state === 'running') {
      if (this.post) {
        this.flush()
        this.post(msg)
      } else if (msg.type === 'event' && this.cues.length < 12) this.cues.push({msg,expires:Infinity})
      return
    }
    // Stop an existing horn even during an interruption. A fresh tap can
    // contain both edges before the browser finishes the first resume().
    if (msg.type === 'horn' && !msg.held) {
      this.post?.(msg)
      if (!this.cues.some(c => c.msg.type === 'horn' && c.msg.held)) return
    }
    if (!this.post || !this.latest?.manual || this.latest.paused || !this.latest.volume) return
    if (this.cues.length === 12) this.cues.shift()
    this.cues.push({msg,expires:performance.now()+150})
  }
  private frame(frame:Frame) {
    if (!this.ctx || this.abort.signal.aborted) return
    const { camera, manual, paused, volume } = frame
    const changed = this.latest && (camera !== this.latest.camera || this.latest.manual !== manual || frame.at < this.latest.at)
    if (paused || !volume || changed) this.cues.length = 0
    this.latest = frame
    this.framePending = true
    this.flush()
    setTripAudioEnabled(this.ctx,!paused && volume > 0)
  }
  update(sim:Simulation, camera:Listener, paused:boolean, volume:number, rate:number, car = 0, passing = Infinity) {
    if (!this.ctx || this.abort.signal.aborted) return
    this.frame(acousticFrame(sim, camera, paused, volume, rate, car, passing))
  }
  updatePlatform(frame:PlatformSound, paused:boolean, volume:number, rate:number) {
    this.frame({ ...frame, type:'platform', manual:false, camera:'platform', paused, volume, rate })
  }
  platformEvent(name:EventName, frame:PlatformSound, dir:1|-1) {
    if (this.latest?.type !== 'platform' || this.latest.paused || !this.latest.volume) return
    const train = frame.trains.find(train=>train.dir === dir)
    if (train) this.cue({ type:'event', name, at:frame.at, side:0, doors:train.doors, dir })
  }
  event(name:EventName, sim:Simulation) {
    if (!this.ctx || this.latest?.type === 'platform') return
    this.cue({ type:'event', name, at:sim.elapsed, side:sim.current.side, doors:sim.doors })
  }
  notch(sim:Simulation) {
    if (sim.mode !== 'drive' || !this.latest?.manual || !this.latest.volume || this.latest.paused) return
    this.cue({ type:'notch', notch:sim.notch })
  }
  horn(held:boolean) {
    if (held && (!this.latest?.manual || !this.latest.volume || this.latest.paused)) return
    this.cue({ type:'horn', held })
  }
  dispose() {
    if (this.abort.signal.aborted) return
    this.abort.abort()
    releaseTripAudio(this.ctx)
    this.post?.({ type:'dispose' })
    if (this.connected && 'onaudioprocess' in this.connected) this.connected.onaudioprocess = null
    if (this.connected && 'port' in this.connected) this.connected.port.close()
    this.connected?.disconnect()
    this.connected = undefined
    this.post = undefined
    this.ctx = undefined
    this.cues.length = 0
  }
}
