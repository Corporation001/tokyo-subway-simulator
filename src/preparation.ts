import type {Tracks} from './course.ts'
import {branches} from './lines.ts'

// Weights describe preparation work, not elapsed time or bytes. Independent
// jobs can finish in any order. The last frame belongs to the actual reveal.
const stages={
  engine:[5,'運転システムを準備中','Starting the simulator'],
  tracks:[6,'線路を読み込み中','Loading tracks'],
  surfaces:[34,'照明と素材を読み込み中','Loading lights and materials'],
  scenery:[5,'沿線の景観を読み込み中','Loading scenery'],
  ads:[4,'車内の掲示を準備中','Loading carriage details'],
  fonts:[3,'駅名標を準備中','Preparing signs'],
  lighting:[5,'光源と反射を準備中','Preparing lights and reflections'],
  train:[7,'車両を組み立て中','Building the train'],
  platform:[7,'線路とホームを配置中','Setting up the platforms'],
  shaders:[8,'描画を準備中','Preparing graphics'],
  frame:[5,'最初の画面を描画中','Drawing the first frame'],
  audio:[10,'音声を準備中','Preparing audio'],
  ready:[1,'まもなく開始します','Starting your trip']
} as const
export type Stage=keyof typeof stages
export type Report=(stage:Stage,fraction?:number)=>void
const order=Object.keys(stages) as Stage[]

export function preparation(show:(percent:number,ja:string,en:string)=>void):Report{
  const done=new Map<Stage,number>()
  let previous=-1,last:Stage|undefined
  function draw(){
    let work=0
    for(const stage of order)work+=stages[stage][0]*(done.get(stage)??0)
    const next=order.find(stage=>done.get(stage)!==1)
    const percent=next?Math.min(99,Math.floor(work)):100
    if(previous===percent&&last===next)return
    previous=percent;last=next
    const [,ja,en]=stages[next??'ready']
    show(percent,ja,en)
  }
  draw()
  return (stage,fraction=1)=>{
    if(!Number.isFinite(fraction)||fraction<=(done.get(stage)??0))return
    done.set(stage,Math.min(1,fraction))
    draw()
  }
}

export const nextFrame=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()))

// Existing synchronous users (cab checks, traffic and identity changes)
// consume exactly the same assembly steps as a new trip.
export function finishNow<T>(parts:Generator<number,T>){
  let step=parts.next()
  while(!step.done)step=parts.next()
  return step.value
}

// Start fetching the route data alongside the game chunk on the first trip.
// A cancelled request must not poison retries or another trip.
let cached:Tracks|undefined
export async function loadTracks(signal:AbortSignal):Promise<Tracks>{
  if(cached)return cached
  const response=await fetch('/data/courses.json',{signal})
  if(!response.ok)throw Error('Track data unavailable')
  const tracks:Tracks=await response.json()
  if(!branches.every(code=>tracks[code]?.length===2&&tracks[code].every(track=>track.stops?.length&&track.zones?.length)))
    throw Error('Incomplete track data')
  if(!signal.aborted)cached=tracks
  return tracks
}
