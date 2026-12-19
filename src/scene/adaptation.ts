import {clamp,mix,smoothstep} from '../lines.ts'
import type {LightMode} from './materials.ts'

/** Shadow cast by a portal with the light behind its roof. Project from
 * the lintel to the track, allowing a soft edge across the cutting. */
export function roofShadow(outward:number,elevation:number){
  return clamp(-4.2*outward/Math.max(.08,elevation),0,36)
}

/** Exposure is driven by large, stable parts of the scene, never individual
 * lamps, signals or a passing train. Ray is positive on the daylight side. */
export function metering(mode:LightMode,station:number,ray:number,reduced:boolean){
  const enclosed=.98-.18*station
  const outside=mode==='day'?.585:mode==='dusk'?.81:1.01
  const weight=reduced?smoothstep(-41,39,ray):smoothstep(-17,20,ray)
  return mix(enclosed,outside,weight)
}

/** Real seconds, even on a 4x train. The eye loses dark sensitivity faster
 * than it recovers it. Shorten and soften the transient for reduced motion. */
export class Adaptation{
  private ev?:number
  private last?:number
  sample(target:number,now:number|undefined,reduced:boolean){
    const goal=Math.log2(target)
    this.ev??=goal
    const dt=now===undefined||this.last===undefined?0:(now-this.last)*.001
    this.last=now
    // Menu redraws and time spent with a suspended page aren't observations.
    if(dt>0&&dt<.25){
      const delta=goal-this.ev
      const tau=reduced?.105:delta<0?.365:.76
      const limit=Math.min(dt,.05)*(reduced?.72:1.05)
      this.ev+=clamp(delta*-Math.expm1(-dt/tau),-limit,limit)
    }
    return 2**this.ev
  }
}
