import {tr} from './i18n.ts'
import {$,all,icon,toast} from './ui.ts'

const installed='(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui), (display-mode: window-controls-overlay)'

export function isStandalone(){
  return (navigator as Navigator & {standalone?:boolean}).standalone===true||
    (!document.fullscreenElement&&matchMedia(installed).matches)
}

export function canToggleFullscreen(){
  return !isStandalone()&&!!document.fullscreenEnabled&&
    typeof document.documentElement.requestFullscreen==='function'&&typeof document.exitFullscreen==='function'
}

function fullscreenState(){
  const exit=!!document.fullscreenElement
  const label=exit?tr('全画面を解除（F）','Exit full screen (F)'):tr('全画面（F）','Full screen (F)')
  return {label,symbol:icon(exit?'Minimize':'Fullscreen',19),hidden:!canToggleFullscreen()}
}

export function fullscreenButton(menu=false){
  const {label,symbol,hidden}=fullscreenState()
  return `<button class="ib full" ${menu?'data-act':'data-do'}="full" title="${label}" aria-label="${label}"
    ${hidden?'hidden':''}>${symbol}</button>`
}

export function followDisplay(){
  const sync=()=>{
    const {label,symbol,hidden}=fullscreenState()
    for(const b of all('.full')){
      b.hidden=hidden
      b.innerHTML=symbol
      b.title=label
      b.setAttribute('aria-label',label)
    }
    const shortcut=$('#fullscreen-key')
    if(shortcut)shortcut.hidden=hidden
  }
  document.addEventListener('fullscreenchange',sync)
  matchMedia(installed).addEventListener('change',sync)
  window.addEventListener('pageshow',sync)
}

export async function toggleFullscreen(){
  if(!canToggleFullscreen())return
  try{
    if(document.fullscreenElement)await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  }catch{
    toast(tr('全画面に切り替えられませんでした。ブラウザの設定をご確認ください。','Could not switch to full screen. Check your browser settings.'))
  }
}
