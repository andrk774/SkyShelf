// Self-contained raster fixtures. Only one SQLite page or tile is read per
// request. The database itself is created and serialized in memory.
const J=require('../app/src/main/assets/journal.js')
const assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
function geoImage(le,epsg=4326){
  const bytes=new Uint8Array(512),d=new DataView(bytes.buffer)
  const u16=(at,v)=>d.setUint16(at,v,le),u32=(at,v)=>d.setUint32(at,v,le)
  const tags=[[256,4,[2]],[257,4,[2]],[258,3,[8,8,8]],[259,3,[1]],[262,3,[2]],[273,4,[500]],
    [277,3,[3]],[278,4,[2]],[279,4,[12]],[33550,12,[.5,.25,0]],[33922,12,[0,0,0,11,51,0]],
    [34735,3,[1,1,0,3,1024,0,1,2,1025,0,1,1,2048,0,1,epsg]]]
  u16(0,le?0x4949:0x4d4d);u16(2,42);u32(4,8);u16(8,tags.length)
  let next=200
  tags.forEach(([id,type,list],i)=>{
    const k=10+12*i,size=type===3?2:type===4?4:8
    u16(k,id);u16(k+2,type);u32(k+4,list.length)
    let ptr=k+8
    if(size*list.length>4){ptr=next;u32(k+8,next);next+=size*list.length}
    list.forEach((v,j)=>{
      const at=ptr+size*j
      if(type===3)u16(at,v)
      else if(type===4)u32(at,v)
      else d.setFloat64(at,v,le)
    })
  })
  bytes.set([255,0,0,0,255,0,0,0,255,255,255,255],500)
  return bytes.buffer
}
function tileDatabase(){
  return new Blob([execFileSync('python3',['-c',`
import sqlite3,sys
c=sqlite3.connect(':memory:')
c.execute('PRAGMA page_size=512')
c.execute('CREATE TABLE tiles(zoom_level integer, tile_column integer, tile_row integer, tile_data blob)')
for i in range(48):
    c.execute('INSERT INTO tiles VALUES(6,1,?,?)',(i,b'\\x89PNG'+bytes([i])*1300))
c.commit()
sys.stdout.buffer.write(c.serialize())`])])
}
module.exports={geoImage,tileDatabase}
if(require.main===module)(async()=>{
  const a={lat:11,lon:179,x:0,y:0},b={lat:10,lon:-179,x:1,y:1},c={lat:10.5,lon:180,x:.5,y:.5}
  const fit=J.calibrate(a,b,c)
  assert(fit.error<.001&&fit.west===179&&fit.east===-179)
  const drift=J.calibrate(a,b,{...c,lat:c.lat+.001})
  assert(drift.error>110&&drift.error<112)
  assert.throws(()=>J.calibrate(a,a,c))
  const bounds={north:51,south:50.5,east:12,west:11}
  for(const le of [true,false]){
    const result=J.geotiff(geoImage(le))
    assert.deepEqual(result.bounds,bounds)
    assert.deepEqual([...result.pixels.slice(0,8)],[255,0,0,255,0,255,0,255])
    assert.throws(()=>J.geotiff(geoImage(le,3857)))
    assert.throws(()=>J.geotiff(geoImage(le).slice(0,511)))
  }
  const data={...bounds,publisher:'Источник',url:'https://example.org/data',published:'2024-02-29',expires:'2025-01-01',sha256:'1'.repeat(64)}
  const forecast={...data,issuedUTC:'2024-02-29T12:00:00+00:00',validUTC:'2024-12-31T23:00:00+00:00',expiresUTC:'2025-01-01T01:00:00+00:00'}
  assert.match(J.layerInfo(forecast).label,/23:00 — 2025-01-01 01:00 UTC/)
  assert.throws(()=>J.layerInfo({...forecast,expiresUTC:forecast.validUTC}))
  assert.match(J.layerInfo(data).label,/example.org · 2024-02-29 — 2025-01-01/)
  for(const mod of [{published:'2025-02-29'},{expires:'2024-01-01'},{url:'http://example.org'},{sha256:'bad'}])assert.throws(()=>J.layerInfo({...data,...mod}))
  const file=tileDatabase()
  let n=0,total=0
  const source={size:file.size,slice(start,end){total+=end-start;return file.slice(start,end)}}
  for await(const tile of J.tileReader(source)){
    assert.equal(tile.tms,n);assert.equal(tile.bytes.length,1304)
    assert(tile.bounds.north>tile.bounds.south)
    assert(tile.bytes.slice(4).every(v=>v===n))
    if(n===0)assert(total<file.size/2)
    n++
  }
  assert.equal(n,48)
  await assert.rejects(J.tileReader(file.slice(0,380)).next())
  console.log('Карта · контрольная точка, GeoTIFF LE/BE, источник и 48 фрагментов SQLite с переполнением')
})().catch(e=>{console.error(e);process.exitCode=1})
