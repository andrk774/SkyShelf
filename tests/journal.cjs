const assert=require('node:assert/strict')
const J=require('../app/src/main/assets/journal.js')
const C=require('../app/src/main/assets/core.js')
const start=1700000000000
const row=(sec,lon,alt,speed,sat=7)=>C.point({lat:50,lon,altitude:alt,speed,satellites:sat},start+1000*sec)
const track={name:'Круг',rows:[row(0,30,0,0),row(1,30.0001,2,3),row(2,30.0002,0,5),
  row(3,40,-2,8),row(15,40,0,9),C.point({},start+16000),row(17,40,0,0)]}
assert(J.valid(track))
for(const bad of [null,{name:'1',rows:[]},{...track,marks:[null]},{...track,zone:'invalid'},{...track,rows:[track.rows[0],track.rows[0]]}])assert(!J.valid(bad))
const st=J.analyse(track)
assert.equal(st.duration,17)
assert.equal(st.known,3)
assert.equal(st.coverage,3/17*100)
assert(st.path>14&&st.path<15&&st.raw>700000)
assert.deepEqual(st.intervals,[5,0,0,1])
assert.equal(st.missing.length,3)
assert.deepEqual(st.jumps,[3])
assert.equal(st.up,2);assert.equal(st.down,4)
assert.equal(st.low,4)
assert.deepEqual(st.stages,[1,1,1])
assert.equal(st.direct,st.max)
assert.equal(st.farthest,3)
assert.equal(st.moving,6.5)
assert(st.gpsSpeed[1]>7)
assert.equal(st.gpsSpeed[4],null)
assert(st.path3d>st.path)
assert.equal(st.vertical[1],2)
assert.equal(st.vertical[4],null)
assert.deepEqual(st.cross,[[2,'↓']])
assert.deepEqual(st.bounds,[50,50,30,40])
assert.equal(st.full[1],600/7)
assert.equal(st.full[6],0)
const paused={...track,breaks:[2],marks:[{i:2,text:'Старт'}],uid:'f0123456789a'}
assert(J.analyse(paused).path<8)
assert.equal(J.analyse({...track,rows:track.rows.slice(0,1)}).coverage,null)
if(!globalThis.crypto)globalThis.crypto=require('node:crypto').webcrypto
const cut=J.slice(paused,1,3)
assert.equal(cut.parent,paused.uid)
assert.deepEqual(cut.breaks,[1]);assert.equal(cut.marks[0].i,1);assert.equal(track.rows.length,7)
assert.equal(J.analyse(cut).duration,2)
const data=J.table('\ufefflong;timestamp;широта;alt;speed;name\r\n37,12;1700000000;55;100;10;"два\nслова ""с кавычками"""\r\n181;1700000001;55;100;N/A;bad\n')
assert.equal(data.records[0].row[5],'два\nслова "с кавычками"')
assert.equal(data.unit,'s');assert.equal(data.sep,';')
assert.throws(()=>J.table('a,b\n"no'),/кавычка/)
const result=J.convert(data,{map:data.map.map((v,k)=>k===2?0:v),feet:true,mph:true})
assert.equal(result.rows.length,1)
assert.equal(result.rows[0][0],start)
assert.equal(result.rows[0][2],37.12)
assert.equal(result.rows[0][3],30.48)
assert.equal(result.rows[0][4],4.4704)
assert.match(result.errors[0].reason,/Строка 4, столбец 1/)
const dup=J.table('time\tlat\tlon\tspeed\n200\t1\t1\tN/A\n100\t3\t4\t-999\n200\t1\t1\tN/A')
assert.equal(J.convert(dup).errors.length,2)
const sorted=J.convert(dup,{sort:true,blank:'-999'})
assert.equal(sorted.moved,2)
assert.equal(sorted.rows[0][4],null);assert.equal(sorted.rows[1][4],null)
assert.match(sorted.errors[0].reason,/повторяет строку 2/)
assert.equal(J.timestamp('2024-02-15T05:00:00+05:00','iso'),J.timestamp('2024-02-15T00:00:00Z','iso'))
assert.equal(J.timestamp('2024-02-15 05:00:00','iso','+05:00'),J.timestamp('2024-02-15T00:00:00Z','iso'))
assert.throws(()=>J.timestamp('2024-02-15 05:00:00','iso'),/UTC/)
assert(Number.isNaN(J.timestamp('2024-02-30T00:00:00Z','iso')))
assert.deepEqual(J.convert(J.table(C.csv(C.demo()))).rows,C.demo())
assert.deepEqual(J.jsonRead(J.geoWrite(paused)).rows.map(r=>r.slice(0,3)),track.rows.filter(r=>r[1]!=null).map(r=>r.slice(0,3)))
assert.throws(()=>J.jsonRead('{"schema":"SkyShelf/2"}'),/версия/)
const json=J.jsonRead(JSON.stringify({schema:'SkyShelf/1',track:{...paused,tags:'панорама',note:'вечер'}}))
assert.equal(json.tags,'панорама');assert.equal(json.note,'вечер');assert.deepEqual(json.marks,paused.marks)
assert.equal(J.gpxWrite(paused).split('<trkseg>').length,5)
assert.deepEqual(J.nearest(start+1300,[track]),{delta:-300,i:1,j:0})
assert.equal(J.nearest(NaN,[track]),null)
assert.equal(J.stacks([{pixels:[0,5]},{pixels:[9,8]},{pixels:[80,90]}]).length,2)
const img=new ArrayBuffer(144),d=new DataView(img)
d.setUint16(0,0xffd8);d.setUint16(2,0xffe1);d.setUint16(4,140);d.setUint32(6,0x45786966)
d.setUint16(12,0x4949);d.setUint16(14,42,true);d.setUint32(16,8,true);d.setUint16(20,3,true)
function tag(p,k,type,count,v){d.setUint16(p,k,true);d.setUint16(p+2,type,true);d.setUint32(p+4,count,true);d.setUint32(p+8,v,true)}
tag(22,0x9003,2,20,60);tag(34,0x9011,2,7,80);tag(46,0x8827,3,1,400)
new Uint8Array(img,72,20).set(Buffer.from('2024:01:02 03:04:05'))
new Uint8Array(img,92,7).set(Buffer.from('+03:00'))
assert.equal(J.exif(img).time,Date.parse('2024-01-02T00:04:05Z'))
assert.equal(J.exif(img).iso,400)
assert.deepEqual(J.exif(img.slice(0,30)),{})
assert.deepEqual(J.parseSrt('1\r\n00:00:01,200 --> 00:00:03,000\r\nСтрока 1\r\n2\r\n'),[{start:1.2,end:3,text:'Строка 1\n2'}])
assert.throws(()=>J.parseSrt('1\nno'),/SRT/)
console.log('Журнал · проверены измерения, паузы, фрагменты, CSV, GPX, JSON, GeoJSON, EXIF и SRT')
const nmea=J.parseNmea('$GPRMC,123519,A,4807.038,N,01131.000,E,022.4,084.4,230394,003.1,W*6A\n$GPRMC,123519,A,4807.038,N,01131.000,E,022.4,084.4,230394,003.1,W*6B')
assert.equal(nmea.rows[0][0],Date.parse('1994-03-23T12:35:19Z'));assert.equal(nmea.errors.length,1)
assert.equal(nmea.course[0],84.4)
assert(Math.abs(J.courseDelta({...track,course:[0,90]},1))<.1)
assert.equal(J.courseDelta({...track,course:[0,90]},0),null)
const hover={rows:Array.from({length:7},(_,i)=>row(i,30,1,0))}
assert.deepEqual(J.spatial(hover,5).near,[[0,6,0]])
assert.deepEqual(J.spatial({rows:[row(0,30,1,0),row(21,30,1,0)]},5).revisits,[[0,1]])
assert.equal(J.compareIndex(track,track,2,2,3,false),3)
assert.equal(J.compareIndex(track,track,1,0,0,true),1)
assert.deepEqual(J.envelope([0,1,2,3,4],[0,12,1,2,3],2).get(0),[0,12])
const verifyZip=(encoded,kind)=>{
  const data=Buffer.from(encoded,'base64')
  const test=require('node:child_process').spawnSync('python3',['-c',`
import sys,io,zipfile,xml.etree.ElementTree as et
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as z:
    assert z.testzip() is None
    if sys.argv[1]=='xlsx':
        for name in z.namelist(): et.fromstring(z.read(name))
        sheet=et.fromstring(z.read('xl/worksheets/sheet1.xml'))
        assert len(sheet.findall('.//{*}row')) == 8
        assert sheet.find('.//{*}c[@r="B2"]').get('t') == 'n'
        assert sheet.find('.//{*}c[@r="K2"]').get('t') == 'inlineStr'
        assert sheet.find('.//{*}c[@r="K2"]/{*}is/{*}t').text == '=TEST & <x>'
        assert not sheet.findall('.//{*}f')
    else: assert z.read('архив.json') == b'{}'
`,kind],{input:data})
  assert.equal(test.status,0,test.stderr.toString())
}
verifyZip(J.zip([['архив.json','{}']]),'zip')
global.e=v=>v.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
global.Sky={saveNamed(type,body,stem){
  assert.match(stem,/^Круг-\d{4}-\d{2}-\d{2}-f0123456789a$/)
  assert.equal(type,'xlsx');verifyZip(body,type)
}}
global.toast=msg=>{throw Error(msg)}
J.exportTrack({...paused,site:'=TEST & <x>'},'xlsx')
console.log('Журнал · NMEA, сравнение, остановки, экстремумы и проверка ZIP/XLSX через Python')
assert.deepEqual(J.cropRect(800,360,640,360,.5),[80,0,640,360])
assert.deepEqual(J.wave([.5,-.9,.1,-.2],2),[.9,.2])
assert.equal(J.fade(.25,2,.5),.5)
assert.equal(J.fade(1,2,.5),1)
assert.equal(J.fade(2,2,.5),0)
for(const [w,h] of [[800,360],[360,800],[600,580]]){
  for(let degrees=0;degrees<=45;degrees++){
    const r=degrees*Math.PI/180,[a,b]=J.insideRect(w,h,r)
    assert(a>0&&b>0&&a*Math.cos(r)+b*Math.sin(r)<=w+.0001&&a*Math.sin(r)+b*Math.cos(r)<=h+.0001)
  }
}
const raw=new ArrayBuffer(64),ifd=new DataView(raw)
ifd.setUint16(0,0x4949);ifd.setUint16(2,42,true);ifd.setUint32(4,8,true)
ifd.setUint16(8,2,true)
for(const [k,v,j] of [[513,42,10],[514,8,22]]){
  ifd.setUint16(j,k,true);ifd.setUint16(j+2,4,true);ifd.setUint32(j+4,1,true);ifd.setUint32(j+8,v,true)
}
ifd.setUint16(42,0xffd8)
assert.equal(J.dngJpeg(raw).byteLength,8)
assert.equal(J.dngJpeg(raw.slice(0,23)),null)
assert.equal(J.focusScore({width:3,height:3,data:Array(36).fill(100)},.5,.5),0)
// Two loops share the origin. A shorter first loop must still align the second visit.
const loop=n=>Array.from({length:n},(_,i)=>[i,0]).concat(
  Array.from({length:n},(_,i)=>[n,i]),Array.from({length:n},(_,i)=>[n-i,n]),Array.from({length:n},(_,i)=>[0,n-i]))
const loops=(a,b)=>({rows:[...loop(a),...loop(b),[0,0]].map(([x,y],i)=>C.point({lat:1+y/10000,lon:2+x/10000},i*1000))})
assert.equal(J.compareIndex(loops(6,6),loops(2,6),24,0,0,'turns'),8)
assert.equal(J.compareIndex(loops(6,6),loops(2,6),30,0,0,'turns'),14)
assert.equal(J.compareIndex(loops(6,6),{...loops(2,6),breaks:[2]},30,0,0,'turns'),-1)
assert.equal(J.compareIndex(loops(6,6),loops(1,0),30,0,0,'turns'),-1)
