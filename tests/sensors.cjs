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
  if(['nominal','related'].includes(r.kind)){
    assert(r.note,key)
    assert.match(data.size(r),/^≈/,key)
  }
  if(r.pitch)assert(r.scope,key)
  if(['paper','estimate','nominal','related'].includes(r.kind))assert(r.sources.some(s=>!/\.(dji|djicdn)\.com$/.test(new URL(s).hostname)),key)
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
const fc300s=get('Phantom 3 Advanced')[0]
assert.equal(fc300s.kind,'paper')
assert.deepEqual(fc300s.mm,[6.16,4.62])
assert.equal(fc300s.sources.filter(url=>url.includes('doi.org/10.3390/')).length,2)
assert.match(fc300s.note,/6,317 × 4,738/)
const [visible,ir]=get('Mavic 2 Enterprise Advanced')
assert.equal(visible.kind,'estimate')
assert.equal(visible.pixels,'8000×6000')
assert.equal(visible.pitch,0.8)
assert.deepEqual(visible.mm,[6.4,4.8])
assert.match(visible.note,/IMX586/)
assert.deepEqual(ir.mm,[7.68,6.144])
assert.deepEqual(get('Osmo Pocket 4P').map(r=>r.mm),[[13.11,9.83],[10.07,7.56]])
assert(get('Osmo Pocket 4P').every(r=>r.scope==='Сенсор 4∶3'))
assert.deepEqual(get('Mavic 4 Pro')[0].mm,[17.8176,11.8784])
assert.deepEqual(get('Zenmuse Z3')[0].mm,get('Zenmuse X3')[0].mm)
assert.deepEqual(get('Mavic 3TA').map(r=>r.kind),['related','related','grid'])
assert.equal(get('Zenmuse XT2').find(r=>r.format!=='ИК').pitch,1.9)
assert(get('Zenmuse L3').every(r=>!r.pitch))
for(const name of ['Matrice 5T','Matrice 5TD']){
  assert.equal(get(name).filter(r=>r.pitch===8).length,1)
  assert(get(name).filter(r=>r.pitch===8).every(r=>r.format==='ИК'))
}
const [lw,lh]=get('Lito 1')[0].mm
assert(Math.abs(lw*lh-29)<1e-6)
assert(Math.abs(lw/lh-4/3)<1e-6)
assert.deepEqual(get('Zenmuse X7').map(r=>r.mm),[[23.5,15.7],[23.5,12.5]])
assert.deepEqual(get('Zenmuse P1').map(r=>r.mm),[[35.9,24],[34,19]])
for(const name of ['Avata 360','Osmo 360']){
  assert.equal(get(name).length,2)
  for(const module of get(name)){
    assert.equal(module.pixels,'4000×4000')
    assert.match(module.mode,/8K/)
    assert.deepEqual(module.mm,[9.6,9.6])
  }
}
assert(get('Osmo 360 II').every(r=>r.kind==='related'&&!r.pitch&&!r.pixels))
for(const name of ['Osmo Action 6','Osmo Nano']){
  const [photo,video]=get(name)
  assert.notEqual(photo.pitch,2.4)
  assert.equal(video.pitch,2.4)
  assert.match(video.mode,/Видео 4K/)
}
assert.deepEqual(get('Osmo Action 6')[1].mm,[9.216,9.216])
assert.deepEqual(get('Osmo Nano')[1].mm,[9.216,6.912])
assert.deepEqual(get('Osmo Nano')[0].mm,[8.23536,6.17652])
assert.equal(get('Osmo Nano')[0].kind,'estimate')
assert.equal(get('Phantom 3 SE')[0].kind,'nominal')
assert.deepEqual(get('Phantom 3 SE')[0].mm,[6.3,4.7])
for(const row of [get('Mini 5 Pro')[0],get('Air 3S')[0],get('Mavic 4 Pro')[2],get('Neo 2')[0]]){
  assert.match(row.note,/DroneCompare/)
  assert(data.approximate(row))
}
assert.equal(get('Osmo Action 5 Pro')[0].pitch,1.2)
assert.deepEqual(get('Pocket 2')[0].mm,[7.3728,5.5296])
assert(data.detail(get('Avata 2')[0],(url,label)=>label).includes('airpixels.com'))
console.log('Camera catalogue',keys.size,'records,',sources.size,'references',byKind)
