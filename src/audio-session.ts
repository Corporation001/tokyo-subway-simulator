// navigator.audioSession is optional and isn't in every TypeScript DOM library.
type PageSession = {
  type:'auto' | 'ambient' | 'playback' | 'play-and-record' | 'transient' | 'transient-solo'
  readonly state?:'inactive' | 'active' | 'interrupted'
  addEventListener?:EventTarget['addEventListener']
}

function pageSession() {
  try {
    const session = (globalThis.navigator as Navigator & { audioSession?:PageSession })?.audioSession
    if (session && typeof session.type === 'string') return session
  } catch { /* Some embedded browsers restrict access to the session. */ }
}

// The preference belongs to the whole page, not to a mixer. Only restore
// what we changed, and never take over a recording or a navigation prompt.
class PlaybackPreference {
  readonly session = pageSession()
  private original?:'auto' | 'ambient'
  private denied = false

  set(enabled:boolean) {
    const s = this.session
    if (!s) return
    try {
      if (enabled && s.state !== 'interrupted') {
        if (this.denied || this.original) return
        const before = s.type
        if (before !== 'auto' && before !== 'ambient') return
        this.original = before
        s.type = 'playback'
        // An embedded page's permissions policy may silently ignore the write.
        if (s.type !== 'playback') {
          this.original = undefined
          this.denied = true
        }
      } else if (this.original) {
        if (s.type === 'playback') s.type = this.original
        this.original = undefined
      }
    } catch { this.denied = true }
  }
}

let current: { ctx:AudioContext; enable:(value:boolean)=>void; dispose:()=>void } | undefined

/** A direct link can prepare the mixer before the first user activation. */
export function startTripAudio(previous:AudioContext | undefined, volume:number,
  { deferPlayback = false } = {}):AudioContext | undefined {
  current?.dispose()
  const reuse = previous?.state !== 'closed' ? previous : undefined
  const preference = new PlaybackPreference()
  const visible = () => !globalThis.document?.hidden
  let ctx:AudioContext
  try {
    if (!reuse && typeof AudioContext === 'undefined') return
    preference.set(!deferPlayback && volume > 0 && visible())
    ctx = reuse ?? new AudioContext({ latencyHint:'interactive' })
  } catch {
    preference.set(false)
    return
  }

  const lifetime = new AbortController()
  const signal = lifetime.signal
  let enabled = volume > 0, generation = 0
  const requestPlayback = () => {
    const attempt = ++generation
    const play = !deferPlayback && enabled && visible() && ctx.state !== 'closed'
    preference.set(play)
    if (!play || ctx.state === 'running') return
    // A user can resume from both "suspended" and Safari's "interrupted".
    // A late rejection from an earlier gesture must not undo a fresh one.
    const failed = () => { if (attempt === generation && ctx.state !== 'running') preference.set(false) }
    try { void ctx.resume().catch(failed) } catch { failed() }
  }
  const enable = (value:boolean) => {
    if (enabled === value) return
    enabled = value
    if (enabled && visible()) deferPlayback = false // explicit unmute or resume
    requestPlayback()
  }
  const gesture = (event:Event) => {
    if (signal.aborted || !event.isTrusted || !enabled || !visible() || ctx.state === 'closed') return
    if (!deferPlayback && ctx.state === 'running') return
    if (event.type === 'keydown' && (event as KeyboardEvent).repeat) return
    deferPlayback = false
    // A touch may only activate audio on release. A blocked resume() promise
    // can stay pending forever, so it must not lock out the next gesture.
    requestPlayback()
  }
  const stateChanged = () => {
    if (signal.aborted) return
    if (ctx.state === 'closed') releaseTripAudio(ctx)
    else preference.set(!deferPlayback && enabled && visible() && ctx.state === 'running')
  }
  const dispose = () => {
    ++generation
    lifetime.abort()
    preference.set(false)
    current = undefined
  }
  current = {ctx,enable,dispose}
  ctx.addEventListener?.('statechange',stateChanged,{signal})
  globalThis.document?.addEventListener?.('visibilitychange',stateChanged,{signal})
  // Run before the cab controls capture the pointer or consume the key.
  for (const type of ['keydown','pointerdown','pointerup','touchend','click']) {
    globalThis.document?.addEventListener?.(type,gesture,{capture:true,passive:true,signal})
  }
  try { preference.session?.addEventListener?.('statechange',stateChanged,{signal}) } catch { /* Optional. */ }
  requestPlayback()
  return ctx
}

export function setTripAudioEnabled(ctx:AudioContext, enabled:boolean) {
  if (current?.ctx === ctx) current.enable(enabled)
}

/** A restart reuses the context but retires the old trip's listeners. */
export function releaseTripAudio(ctx:AudioContext | undefined) {
  if (ctx && current?.ctx === ctx) current.dispose()
}

export function endTripAudio(ctx:AudioContext | undefined) {
  releaseTripAudio(ctx)
  if (!ctx || ctx.state === 'closed') return
  try { void ctx.close().catch(()=>{}) } catch { /* The page can already be closing. */ }
}
