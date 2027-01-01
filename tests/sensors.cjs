'use strict'
const assert=require('node:assert/strict')
const models=require('../app/src/main/assets/models.json')
const data=require('../app/src/main/assets/sensors')
const {cameras}=require('../app/src/main/assets/research')
const {channels,rowsFor,labels,other}=data
const keys=new Set()
const sources=new Set()
const byKind={}
for(const r of channels){
  const key=[r.model,r.channel,r.mode,r.format,r.pixels].join('|')
  assert(!keys.has(key),key)
  keys.add(key)
  assert(labels[r.kind]&&r.format&&r.sources.length,key)
  assert(!r.pixels||/^\d+×\d+$/.test(r.pixels),key)
  assert.equal(!!r.mm,!['missing','disputed'].includes(r.kind),key)
  assert.equal(!!r.pitch,['grid','estimate'].includes(r.kind),key)
  if(r.mm)assert(r.mm.length===2&&r.mm.every(n=>Number.isFinite(n)&&n>0&&n<100),key)
  if(r.pitch){
    r.pixels.split('×').forEach((n,i)=>assert(Math.abs(r.mm[i]-n*r.pitch/1000)<1e-6,key))
    assert.match(data.size(r),/^≈/)
  }
  for(const url of r.sources){
    const parsed=new URL(url)
    assert(parsed.protocol==='https:'&&!parsed.username&&!parsed.password&&!parsed.port,key)
    sources.add(url)
  }
  assert(r.sources.some(s=>/\.(dji|djicdn)\.com$/.test(new URL(s).hostname)),key)
  if(['paper','estimate'].includes(r.kind))assert(r.sources.some(s=>!/\.(dji|djicdn)\.com$/.test(new URL(s).hostname)),key)
  assert.doesNotMatch(data.detail(r,url=>url),/undefined|NaN|Infinity/)
  byKind[r.kind]=(byKind[r.kind]||0)+1
}
for(const m of models)assert.notEqual(rowsFor(m.name).length>0,!!other[m.name],m.name)
for(const [model,lens,format] of cameras){
  const r=rowsFor(model).find(r=>r.channel===lens||r.channel.startsWith(lens+' '))
  assert(r&&r.mm&&r.format===format,model+' '+lens)
}
const get=name=>rowsFor('DJI '+name)
assert.equal(get('Osmo Mobile').length,0)
assert.equal(get('Inspire 2').length,0)
assert.equal(get('Mavic 3M').length,5)
assert.equal(get('P4 Multispectral').length,6)
assert(get('P4 Multispectral').every(r=>r.kind==='dji'&&r.mm[0]===4.96))
assert.equal(get('Mavic 3 Pro').length,3)
assert.deepEqual(get('Mavic 3T').map(r=>r.mm),[[6.4,4.8],[6.4,4.8],[7.68,6.144]])
assert.deepEqual(get('Mavic 3TA')[2].mm,[5.12,4.096])
assert.deepEqual(get('Mavic 2 Enterprise Dual')[1].mm,[1.92,1.44])
assert.deepEqual(get('Matrice 5T').find(r=>r.format==='ИК').mm,[10.24,8.192])
assert.deepEqual(get('Mini 3')[0].mm,[9.652608,7.239456])
assert.equal(get('Mavic 2 Zoom')[0].pixels,get('Phantom 3 Professional')[0].pixels)
assert.notDeepEqual(get('Mavic 2 Zoom')[0].mm,get('Phantom 3 Professional')[0].mm)
assert.equal(get('Phantom 3 Advanced')[0].kind,'disputed')
assert.deepEqual(get('Zenmuse X7').map(r=>r.mm),[[23.5,15.7],[23.5,12.5]])
assert.deepEqual(get('Zenmuse P1').map(r=>r.mm),[[35.9,24],[34,19]])
assert.equal(get('Avata 360').length,2)
assert(get('Avata 360').every(r=>!r.pitch))
console.log('Camera catalogue',keys.size,'records,',sources.size,'references',byKind)
