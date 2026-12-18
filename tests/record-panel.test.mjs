import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {branches,networkFrom} from '../src/lines.ts'
import {displayLine} from '../src/identity.ts'
import {setLanguage,serviceType} from '../src/i18n.ts'
import {departures,stationRun} from '../src/services.ts'
import {RecordBook} from '../src/records.ts'
import {recordPanel} from '../src/record-panel.ts'
import {lineList} from '../src/dialogs.ts'

const net=networkFrom(JSON.parse(readFileSync(new URL('../public/data/rail.json',import.meta.url),'utf8')))
const forbidden=/東京メトロ|東京地下鉄|都営|東京都交通局|Tokyo Metro|Toei|Fライナー|THライナー|S-TRAIN|エアポート快特|<script/i
const fictional=html=>{
  assert.doesNotMatch(html,forbidden)
  for(const l of Object.values(net)){
    assert.ok(!html.includes(l.name)&&!html.includes(l.en),l.code)
  }
}
const arrival={automatic:false,corrected:false,assisted:false,error:-.042,score:98,name:'東京メトロ<script>'}

test('records and line selection use only localized fictional display identities for every playable service',()=>{
  const book=new RecordBook(net)
  for(const code of branches){
    const line=net[code]
    for(const from of line.stops.keys())for(const dir of [1,-1]){
      for(const {id,stopIndices} of departures(line,from,dir)){
        book.arrive(stationRun(line,from,dir,id),{...arrival,from,to:stopIndices[1]},730)
      }
    }
  }
  for(const lang of ['ja','en']){
    setLanguage(lang)
    const data=book.read(),list=lineList(net,branches,'G',false,data)
    assert.equal(list.match(/data-line=/g).length,14)
    fictional(list)
    const summary=recordPanel(net,data,'lines','G')
    assert.equal(summary.match(/data-record-line=/g).length,14)
    assert.ok(summary.includes('14 / 14'))
    fictional(summary)
    const history=recordPanel(net,data,'recent','G')
    assert.equal(history.match(/class="recent-entry"/g).length,50)
    fictional(history)
    for(const code of branches){
      const line=net[code],html=recordPanel(net,data,'detail',code)
      fictional(html)
      const label=displayLine(code)[lang==='ja'?'name':'en']
      assert.ok(html.includes(label)&&summary.includes(label)&&list.includes(label))
      for(const leg of data.lines[code].legs){
        const dir=Math.sign(leg.to-leg.from)
        const service=departures(line,leg.from,dir).find(v=>v.id===leg.service)
        assert.ok(html.includes('data-record-select="'+[code,leg.from,dir,leg.service].join(',')+'"'))
        assert.ok(html.includes(serviceType(service.type)))
      }
    }
  }
})

test('history distinguishes boarding and corrections from ranked manual stops',()=>{
  setLanguage('en')
  const book=new RecordBook(net),plan=stationRun(net.G,8,1)
  book.arrive(plan,{...arrival,from:8,to:9,automatic:true,score:100},700)
  book.arrive(plan,{...arrival,from:9,to:10,corrected:true,score:0},710)
  const html=recordPanel(net,book.read(),'recent','G')
  assert.match(html,/Repositioned/)
  assert.doesNotMatch(html,/100 pts|record-best/)
  const detail=recordPanel(net,book.read(),'detail','G')
  assert.doesNotMatch(detail,/record-best|record-marks[^]*? pts/)
  assert.match(detail,/Ginza → Kyobashi/)
  assert.match(detail,/Kyobashi → Nihombashi/)
})
