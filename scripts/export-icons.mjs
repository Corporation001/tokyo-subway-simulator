// Run with Node 24 and Playwright Chromium or Chrome. The original mark and
// these PNG exports share the artwork terms in public/licenses/art.md.
import {existsSync} from 'node:fs'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {chromium} from 'playwright'

const root=new URL('../public/',import.meta.url)
const source=await readFile(new URL('mark.svg',root),'utf8')
const browser=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:
  existsSync(chromium.executablePath())?{}:{channel:'chrome'})
try{
  const page=await browser.newPage()
  await mkdir(new URL('icons/',root),{recursive:true})
  for(const [file,size,square,scale] of [
    ['icon-192',192,false,1],['icon-512',512,false,1],
    ['maskable-512',512,true,.86],['apple-touch-icon',180,true,1]
  ]){
    const png=await page.evaluate(async({source,size,square,scale})=>{
      const icon=new Image()
      icon.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(source)
      await icon.decode()
      const canvas=document.createElement('canvas')
      canvas.width=canvas.height=size
      const g=canvas.getContext('2d')
      if(square){
        g.fillStyle=new DOMParser().parseFromString(source,'image/svg+xml').querySelector('rect').getAttribute('fill')
        g.fillRect(0,0,size,size)
      }
      const edge=Math.round(size*(1-scale)/2)
      g.drawImage(icon,edge,edge,size-2*edge,size-2*edge)
      return canvas.toDataURL('image/png').split(',')[1]
    },{source,size,square,scale})
    await writeFile(new URL('icons/'+file+'.png',root),Buffer.from(png,'base64'))
  }
}finally{await browser.close()}
