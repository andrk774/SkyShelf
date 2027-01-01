const assert=require('node:assert/strict')
const {build}=require('../app/src/main/assets/privacy.js')
const track={name:'private-serial',note:'private-note',secret:'private-location',rows:[
  [101,50,40,3,4,80,12,30,20,0],[108,51,41,3,4,80,12,30,20,0],[109,null,null,null,null,null,null,null,null,null]
]}
const original=JSON.stringify(track)
for(const mode of ['service','client','owner']){
  const report=build(track,mode,{lat:50,lon:40,radius:20})
  assert(!JSON.stringify(report).includes('private-note'))
  assert(!JSON.stringify(report).includes('private-location'))
  assert.equal(report.rows[0].lat,undefined)
  assert.equal(report.rows[1].lat,mode==='service'?undefined:51)
  assert.equal(report.rows[1].utc_ms,mode==='owner'?108:undefined)
  assert.equal(report.rows[1].elapsed_ms,mode==='owner'?undefined:7)
  if(mode!=='owner')assert(!JSON.stringify(report).includes('private-serial'))
}
assert.equal(JSON.stringify(track),original)
assert.throws(()=>build(track,'bad'))
assert.throws(()=>build(track,'client',{lat:12,lon:13,radius:-1}))
console.log('OK · report isolation, coordinate masking, relative clock and original preserved')
