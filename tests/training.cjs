'use strict'
const assert=require('node:assert/strict')
const t=require('../app/src/main/assets/training.js')
const fixture={version:1,events:t.events,lessons:t.lessons}
const parse=data=>t.parse(JSON.stringify(data))
assert.deepEqual(parse(fixture).cards,t.lessons)
assert.deepEqual(parse(fixture).events,t.events)
assert.deepEqual(parse(t.lessons.slice(0,1)).cards,[t.lessons[0]])
assert.deepEqual(parse({version:1,course:[2,1]}).course,[2,1])
assert.deepEqual(t.valid(['1',0,1,2,99,0,null]),[0,1,2])
assert.throws(()=>t.parse('not-json'))
assert.throws(()=>t.parse(' '.repeat(65537)))
for(const payload of [
  null,{},[],[null],[[1,2,3,4,5]],[['Т','В','Ответ',' ОТВЕТ ','Р']],[['Т','В','Да','Нет',' ']],
  {version:1,lessons:t.lessons,code:'alert(1)'},{version:2,events:t.events},
  {version:1,course:[-1]},{version:1,course:[1,1]},{version:1,course:['1']},{version:1,course:[1],lessons:t.lessons},
  {version:1,events:null},{version:1,events:[null]},{version:1,events:[]},
  {version:1,events:[{...t.events[0],battery:101}]},
  {version:1,events:[{...t.events[0],seconds:2.5}]},
  {version:1,events:[{...t.events[0],signal:false}]},
  {version:1,events:[{...t.events[0],onclick:'alert(1)'}]},
  {version:1,events:[t.events[0],t.events[0]]},
  {version:1,events:Array.from({length:121},(_,i)=>({...t.events[0],seconds:i}))}
])assert.throws(()=>parse(payload))
assert.deepEqual(t.search('409'),[30])
assert(t.search('16 КБ').includes(14))
assert(t.search('bundle_not_match').includes(32))
assert(t.search('enospc').includes(33))
assert(t.roleLists.dev.includes(6))
assert.deepEqual(t.roleLists.pilot.slice(0,5),[1,2,3,4,5])
assert.deepEqual(t.pages(12288).map(p=>p.ok),[true,false])
assert.deepEqual(t.pages(16384).map(p=>p.ok),[true,true])
assert.equal(t.arc(179,-179),2)
assert.equal(t.arc(-179,179),-2)
assert.equal(t.keyframe(3.5),2)
assert.equal(t.keyframe(4),4)
assert.equal(t.sampling(1000).some(s=>s.hit),false)
assert.equal(t.sampling(50).some(s=>s.hit),true)
assert.equal(t.clean(['device','gps']).private.length,1)
assert.deepEqual(t.clean(['device','error','version']).private,[])
assert.deepEqual(t.clean(['device','error']).missing,['version'])
console.log('Training model OK · schema, search, memory, map, keyframes, sampling and redaction')
