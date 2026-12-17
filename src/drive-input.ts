import {cabNotchAt,emergency,notchAt,notchPosition} from './mascon.ts'

// Delegate to the game because switching languages replaces the HUD. Only
// the finger that took the handle can move it or end a button repeat.
export function bindDriveInput(root:HTMLElement,signal:AbortSignal,read:()=>number|null,move:(n:number)=>void,
  gripStops:(x:number,y:number)=>number[]|undefined){
  let held:{id:number,element:HTMLElement}|undefined
  let drag:((y:number,current:number)=>number)|undefined
  let timer=0
  function release(){
    if(!held)return
    const {element,id}=held
    held=undefined;drag=undefined
    window.clearTimeout(timer)
    if(element.hasPointerCapture(id))element.releasePointerCapture(id)
  }
  function end(e:PointerEvent){
    if(e.pointerId===held?.id)release()
  }
  root.addEventListener('pointerdown',e=>{
    if(e.button!==0)return
    const target=e.target as HTMLElement
    const element=target.closest<HTMLElement>('#view,#mascon,[data-act=power],[data-act=brake],[data-act=emergency]')
    if(!element||element.matches(':disabled,[aria-disabled=true]'))return
    const current=read()
    if(current===null)return
    // A non-primary touch may never generate a click. Brake on contact, and
    // don't let the previously held finger put the train back into power.
    if(element.dataset.act==='emergency'){
      e.preventDefault()
      release()
      move(emergency)
      return
    }
    if(held){
      if(held.element.id==='view'&&element.id==='view')e.stopPropagation()
      return
    }
    if(element.id==='view'){
      if(!e.isPrimary)return
      const marks=gripStops(e.clientX,e.clientY)
      if(!marks)return
      // The canvas should not also start a camera drag.
      e.stopPropagation()
      drag=(y,n)=>cabNotchAt(y,marks,n)
    }
    e.preventDefault()
    element.setPointerCapture(e.pointerId)
    held={element,id:e.pointerId}
    if(element.id==='mascon'){
      const {top,height}=element.querySelector('.notches')!.getBoundingClientRect()
      if(height<=0)return release()
      // Grab at the contact point, even near the top or bottom of the grip.
      const grab=target.closest('.grip')
      const origin=grab?e.clientY-height*notchPosition(current):top
      drag=(y,n)=>notchAt(y-origin,height,n)
      if(!grab)move(notchAt(e.clientY-top,height))
    }else if(element.id!=='view'){
      const delta=element.dataset.act==='power'?1:-1
      const repeat=()=>{
        const n=read()
        if(n===null)return release()
        move(n+delta)
        timer=window.setTimeout(repeat,135)
      }
      move(current+delta)
      timer=window.setTimeout(repeat,305)
    }
  },{capture:true,signal})
  root.addEventListener('pointermove',e=>{
    if(!drag||held?.id!==e.pointerId)return
    const current=read()
    if(current===null)return release()
    move(drag(e.clientY,current))
  },{signal})
  root.addEventListener('lostpointercapture',end,{signal})
  root.addEventListener('wheel',()=>{if(held?.element.id==='view')release()},{signal,passive:true})
  window.addEventListener('pointerup',end,{signal})
  window.addEventListener('pointercancel',end,{signal})
  window.addEventListener('resize',release,{signal})
  signal.addEventListener('abort',release,{once:true})
  return release
}
