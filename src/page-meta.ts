/** Shared by the page, the development server and the HTML for link previews. */
export const pageMeta={
  ja:{
    title:'東京の地下鉄シミュレーター ｜ 非公式・個人制作',
    short:'地下鉄シム・非公式',
    description:'東京の地下鉄13路線と方南町支線で、乗車や手動運転を楽しめる非公式・個人制作のブラウザゲームです。駅と経路は実在し、事業者名と路線名は架空です。',
    social:'運行マップで列車を選び、乗客や運転士として東京の地下鉄を体験。事業者名と路線名は架空の、非公式・個人制作のシミュレーターです。',
    locale:'ja_JP',
    manifest:'/manifest.webmanifest',
    loading:'読み込み中',
    fallback:'プレイにはJavaScriptとWebGL 2に対応したブラウザが必要です。'
  },
  en:{
    title:'Tokyo Subway Simulator | Unofficial fan project',
    short:'Subway Fan Sim',
    description:'Ride or drive 13 Tokyo subway lines and the Honancho branch in your browser. This unofficial fan project uses real stations and fictional operator and line names.',
    social:'Pick a train on the map, ride as a passenger or take the controls. An unofficial fan project with fictional operator and line names.',
    locale:'en_US',
    manifest:'/manifest-en.webmanifest',
    loading:'Loading',
    fallback:'To play, use a browser with JavaScript and WebGL 2 enabled.'
  }
} as const

export function pageLinks(origin:string,language:keyof typeof pageMeta){
  const alternate={ja:origin+'/?lang=ja',en:origin+'/?lang=en','x-default':origin+'/'}
  return {canonical:alternate[language],alternate}
}

// The static index contains usable relative links. Only the request's origin
// and a supported language are relevant to the absolute URLs in served HTML.
export function pageHTML(shell:string,url:URL){
  const language=url.searchParams.get('lang')?.toLowerCase()==='en'?'en':'ja'
  const origin=url.origin.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  const {canonical,alternate}=pageLinks(origin,language)
  if(language==='en'){
    shell=shell.replace('<html lang="ja"','<html lang="en"')
    for(const key of Object.keys(pageMeta.ja) as (keyof typeof pageMeta.ja)[]){
      shell=shell.replaceAll(pageMeta.ja[key],pageMeta.en[key])
    }
  }
  return shell.replace(/(<link rel="canonical" href="|<meta property="og:url" content=")[^"]*"/g,
    (_,prefix)=>prefix+canonical+'"')
    .replace(/(<link rel="alternate" hreflang="(ja|en|x-default)" href=")[^"]*"/g,
      (_,prefix,lang:keyof typeof alternate)=>prefix+alternate[lang]+'"')
}
