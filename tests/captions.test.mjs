import {test} from 'node:test'
import assert from 'node:assert/strict'
import {speechRows,checkCaptions,captionText,timedCaptions,alignLyrics,msToClock} from '../src/captions.mjs'
import {empty,normalize} from '../src/project.mjs'
const rows=speechRows([
  {text:'[Music]',start:0,end:35},
  {text:'窗外的雨停了',start:100,end:1750,tokens:[['�',112,114],['外',400,430],['的',710,790],['雨',840,1040]]},
  {text:'远处的灯光慢慢亮起',start:1800,end:3800},
  {text:'我们收好行李',start:4300,end:6800}
],1000,1.25)
test('captions keep segment text across UTF-8 token boundaries and map trim / speed to composition time',()=>{
  assert.equal(rows[0].text,'窗外的雨停了')
  assert.deepEqual(rows.map(q=>[q.start,q.end]),[[1080,2400],[2440,4040],[4440,6440]])
  assert.ok(rows[0].timing[1]>.1)
  assert.equal(msToClock(3600010),'01:00:00,010')
  assert.equal(msToClock(59996,'lrc'),'01:00.00')
  assert.match(captionText(rows),/00:00:01,080 --> 00:00:02,400/)
  assert.match(captionText(rows,'lrc'),/\[00:04.44\]/)
  const p=empty()
  p.layers=timedCaptions(p,rows,'karaoke')
  const copy=normalize(JSON.parse(JSON.stringify(p)))
  assert.deepEqual(copy.layers[0].lyricTime.length,6)
  assert.equal(copy.layers[2].end,193)
  assert.ok(checkCaptions([rows[0],rows[0]]))
})
test('pasted lyrics align to original phrase times and reflow without invented text',()=>{
  const guide='窗外的雨停了\n远处的灯慢慢亮起\n我们收好行李'
  const result=alignLyrics(rows,guide)
  assert.equal(result.rows.map(q=>q.text).join('\n'),guide)
  assert.equal(result.rows[1].start,2440)
  assert.equal(result.rows[1].end,4040)
  assert.equal(result.rows[2].start,4440)
  assert.ok(result.fraction>.9)
  assert.throws(()=>alignLyrics(rows,'irrelevant words'))
  const v=alignLyrics(rows,'窗外的雨\n停了\n远处的灯光慢慢亮起\n我们收好行李')
  assert.ok(v.rows[1].start>1080&&v.rows[1].end<=2440)
})
