import {optionsAt,type Dir,type Journey,type Line,type Network} from './lines.ts'

// Designated transfers between differently named stations, including out-of-gate links.
// https://www.tokyometro.jp/ticket/guide/transfertime/index.html
// https://www.tokyometro.jp/station/line_marunouchi/index.html
// https://www.kotsu.metro.tokyo.jp/subway/fare/regular.html
const connections=[
  ['赤坂見附','永田町'],['溜池山王','国会議事堂前'],['虎ノ門','虎ノ門ヒルズ'],
  ['銀座','銀座一丁目'],['上野広小路','仲御徒町','上野御徒町'],
  ['淡路町','新御茶ノ水','小川町'],['後楽園','春日'],['日比谷','有楽町'],
  ['築地','新富町'],['人形町','水天宮前'],['秋葉原','岩本町'],
  ['東日本橋','馬喰横山'],['新宿','新宿西口']
]

// Only M at Shinjuku connects to Shinjuku-nishiguchi. S and E share Shinjuku itself.
const linked=(line:Line,name:string)=>name!=='新宿'||line.code==='M'

export function interchanges(net:Network,line:Line,start:number,dir:Dir):Journey[]{
  const stop=line.stops[start]
  if(!stop)return []
  const result:Journey[]=[]
  if(line.stops[start-dir])result.push({line,start,dir:dir===1?-1:1})
  const names=[stop.name]
  if(linked(line,stop.name)){
    const group=connections.find(g=>g.includes(stop.name))
    if(group)names.push(...group.filter(name=>name!==stop.name))
  }
  for(const name of names){
    for(const {line:target,index} of optionsAt(net,name)){
      if(target.code===line.code&&index===start)continue
      if(name!==stop.name&&!linked(target,name))continue
      for(const direction of [1,-1] as const){
        if(target.stops[index+direction])result.push({line:target,start:index,dir:direction})
      }
    }
  }
  return result
}
