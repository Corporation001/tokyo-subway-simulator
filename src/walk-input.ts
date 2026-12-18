// A second finger may keep looking around the canvas. Only the owner of
// this pad can move its stick. Lost capture must never leave a walk latched.
export function walkInput(root:HTMLElement,signal:AbortSignal,enabled:()=>boolean){
  let pad:HTMLElement|undefined,owner=-1
  const input={forward:0,across:0,release}
  function release(){
    const node=pad,id=owner
    pad=undefined;owner=-1
    input.forward=input.across=0
    if(!node)return
    node.style.removeProperty('--stick-x');node.style.removeProperty('--stick-y')
    node.classList.remove('held')
    if(node.hasPointerCapture(id))node.releasePointerCapture(id)
  }
  function move(e:PointerEvent){
    if(!pad||e.pointerId!==owner)return
    const r=pad.getBoundingClientRect(),x=e.clientX-r.x-r.width/2,y=e.clientY-r.y-r.height/2
    const max=r.width*.31,d=Math.hypot(x,y),m=Math.max(max,d)
    input.forward=d>3?-y/m:0;input.across=d>3?x/m:0
    pad.style.setProperty('--stick-x',input.across*max+'px')
    pad.style.setProperty('--stick-y',-input.forward*max+'px')
  }
  root.addEventListener('pointerdown',e=>{
    const node=(e.target as Element).closest<HTMLElement>('#walk-pad')
    if(!node||e.button!==0||pad||!enabled())return
    e.preventDefault()
    owner=e.pointerId;pad=node
    node.setPointerCapture(owner);node.classList.add('held');move(e)
  },{signal})
  root.addEventListener('pointermove',move,{signal})
  for(const key of ['pointerup','pointercancel','lostpointercapture'] as const)
    root.addEventListener(key,e=>{if(e.pointerId===owner)release()},{signal})
  signal.addEventListener('abort',release,{once:true})
  return input
}
