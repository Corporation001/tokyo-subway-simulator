import {modal} from './dialogs.ts'
import {place,tr} from './i18n.ts'
import type {Journey} from './lines.ts'
import {stopDetails,tripShare} from './share.ts'
import type {Result} from './simulation.ts'
import type {LinkMode} from './trip-links.ts'
import {$,action,all,escape,icon,toast} from './ui.ts'

const canShare=()=>typeof navigator.share==='function'
type Payload=ReturnType<typeof tripShare>

export function mapLinks(){
  return `<div class="trip-links" role="group" aria-label="${tr('区間の共有','Share trip')}">
    ${action('copy-link','Link2',tr('この区間の地図リンクをコピー','Copy map link for this trip'))}
    ${canShare()?action('share-link','Share',tr('この区間の地図を共有','Share this trip on the map')):''}
    ${action('link-options','ChevronDown',tr('地図・ホーム・乗車・運転のリンクを選ぶ','Choose a map, platform, ride or drive link'),16)}
  </div>`
}

export function resultLinks(result?:Result){
  const copy=result?tr('結果をコピー','Copy result'):tr('区間をコピー','Copy trip')
  const label=result?tr('停車結果を共有','Share stop result'):tr('区間を共有','Share trip')
  let detail=''
  if(result){
    const {points,error,assist}=stopDetails(result)
    detail=`<div class="stop-detail"><b>${points}</b><span>${escape(place(result.name))} · ${error}</span><small>${assist}</small></div>`
  }
  return `${detail}<div class="share-actions" role="group" aria-label="${label}">
    <button data-act="copy-trip">${icon('Copy',16)}<span role="status">${copy}</span></button>
    ${canShare()?`<button data-act="share-trip">${icon('Share',16)}${tr('共有','Share')}</button>`:''}
  </div>`
}

function manualCopy(text:string){
  const label=tr('選択した内容をコピーしてください','Copy the selected text')
  modal(tr('コピーする内容','Copy text'),`<p class="note">${label}</p>
    <textarea readonly class="share-text" aria-label="${label}" rows="6"></textarea>`,'copy',false)
  const field=$<HTMLTextAreaElement>('.share-text')
  field.value=text
  field.focus()
  field.select()
  field.setSelectionRange(0,text.length)
}

let confirmation=0
function confirmCopy(label:HTMLElement){
  window.clearTimeout(confirmation)
  const original=label.dataset.original??label.textContent
  label.dataset.original=original
  label.textContent=tr('コピーしました','Copied')
  confirmation=window.setTimeout(()=>label.textContent=original,1800)
}

/** Stay in the original click's activation. Cancelling the system sheet is
 * not permission to change the clipboard. Denied APIs get a selectable copy. */
export async function sendTrip(data:Payload,native:boolean,linkOnly=false){
  const text=linkOnly?data.url:data.text+'\n'+data.url
  const dialog=$<HTMLDialogElement>('#modal')
  const status=dialog.open?$('#share-status',dialog):null
  const label=!linkOnly?$('#pause-layer:not([hidden]) [data-act=copy-trip] span'):null
  try{
    if(native){
      await navigator.share(data)
    }else{
      await navigator.clipboard.writeText(text)
      if(label)confirmCopy(label)
      else if(status)status.textContent=tr('リンクをコピーしました','Link copied')
      else if(!$('#hub').hidden)toast(tr('リンクをコピーしました','Link copied'),1700)
    }
  }catch(error){
    if(native&&error instanceof DOMException&&error.name==='AbortError')return
    if(status&&(!status.isConnected||!dialog.open))return
    if(!status&&(dialog.open||linkOnly&&$('#hub').hidden||!linkOnly&&!label?.getClientRects().length))return
    manualCopy(text)
  }
}

export function linkOptions(plan:Journey){
  let selected:LinkMode='map'
  const modes=[['map',tr('地図','Map')],['platform',tr('ホーム','Platform')],['ride',tr('乗車','Ride')],['drive',tr('運転','Drive')]] as const
  const payload=()=>tripShare(location.href,plan,selected)
  const label=tr('リンクの開始画面','Open link in')
  modal(tr('区間を共有','Share trip'),`<p class="trip-description"></p>
    <h3>${label}</h3><div class="pills" role="group" aria-label="${label}">
    ${modes.map(([key,name])=>`<button data-link-mode="${key}" aria-pressed="${key===selected}">${name}</button>`).join('')}</div>
    <textarea class="share-text" aria-label="${tr('共有リンク','Share link')}" readonly rows="4"></textarea>
    <div class="share-actions">
      <button id="copy-mode">${icon('Link2',17)}${tr('リンクをコピー','Copy link')}</button>
      ${canShare()?`<button id="share-mode">${icon('Share',16)}${tr('共有','Share')}</button>`:''}
    </div><div id="share-status" role="status"></div>`,'share')
  const field=$<HTMLTextAreaElement>('.share-text')
  const preview=()=>{
    const {url,text}=payload()
    field.value=url
    $('.trip-description').textContent=text
    $('#share-status').textContent=''
  }
  preview()
  field.onclick=()=>field.select()
  const buttons=all('[data-link-mode]')
  for(const button of buttons)button.onclick=()=>{
    selected=button.dataset.linkMode as LinkMode
    for(const b of buttons)b.setAttribute('aria-pressed',String(b===button))
    preview()
  }
  $('#copy-mode').onclick=()=>void sendTrip(payload(),false,true)
  const share=$('#share-mode')
  if(share)share.onclick=()=>void sendTrip(payload(),true,true)
}
