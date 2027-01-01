/* SkyShelf research desk. All inspection is local and read-only.
 * Source scope, assumptions and independent fixtures in docs/research.md. */
;(() => {
'use strict'
const types = {A:'Advanced', P:'Professional'}
const refKey = p => p.name.slice(10,11)+'-'+p.version
const uniq = xs => Array.from(new Set(xs))
const sum = xs => xs.reduce((a,b)=>a+b,0)
const between = (x,l,h) => Math.min(h, Math.max(l,x))
const short = x => String(x).toLowerCase().replace(/[^a-zа-яё0-9]/g,'')
const V = v => String(v).trim().replace(/^v/i,'').split('.').map(Number)
const numeric = v => /^v?\d{1,6}(\.\d{1,6}){0,5}$/i.test(v.trim())
function versionCmp(a,b) {
  const x=V(a),y=V(b)
  for(let i=0;i<Math.max(x.length,y.length);i++) {
    const d=(x[i]||0)-(y[i]||0)
    if(d)return d
  }
  return 0
}
const spec = {
  'DJI Mini 3': ['mini-3','MT3PD','RC-N1,RC','148 × 90 × 62','248 г','V30, 32…256 ГБ','4K 30, O2'],
  'DJI Mini 3 Pro': ['mini-3-pro','MT3M3VD','RC-N1,RC','145 × 90 × 62','<249 г','V30, 32…512 ГБ','4K 60, O3'],
  'DJI Mini 4 Pro': ['mini-4-pro','MT4MFVD,MT4MFVDB','RC-N2,RC 2','148 × 94 × 64','<249 г','V30 U3, 32…512 ГБ','4K 60 HDR, O4'],
  'DJI Phantom 3 Advanced': ['phantom-3-adv','W322B','GL300C','Нескладной','1280 г','Класс 10 или UHS-I, до 64 ГБ','2,7K, Lightbridge'],
  'DJI Phantom 3 Professional': ['phantom-3-pro','W323B','GL300C','Нескладной','1280 г','Класс 10 или UHS-I, до 64 ГБ','4K, Lightbridge']
}
const cameras=[
  ['DJI Mavic 3 Pro','Hasselblad','4/3','24','2,8–11',false,'mavic-3-pro'],
  ['DJI Mavic 3 Pro','Средняя телекамера','1/1,3″','70','2,8',false,'mavic-3-pro'],
  ['DJI Mavic 3 Pro','Телекамера','1/2″','166','3,4',false,'mavic-3-pro'],
  ['DJI Mavic 3E','Широкоугольная','4/3','24','2,8–11',true,'mavic-3-enterprise'],
  ['DJI Mavic 3E','Телекамера','1/2″','162','4,4',false,'mavic-3-enterprise'],
  ['DJI Phantom 4 Pro','Основная','1″','24','2,8–11',true,'phantom-4-pro'],
  ['DJI Phantom 4 Pro V2.0','Основная','1″','24','2,8–11',true,'phantom-4-pro-v2'],
  ['DJI Phantom 4 RTK','Основная','1″','24','2,8–11',true,'phantom-4-rtk']
]
const goggles=[
  ['Goggles 3','DJI Mini 4 Pro','O4','goggles-3'],['Goggles 3','DJI Air 3','O4','goggles-3'],
  ['Goggles 3','DJI Avata 2','O4','goggles-3'],['Goggles Integra','DJI Avata','O3+','goggles-integra']
]
const profile=name=>cameras.filter(x=>x[0]===name)
function manualDiff(a,b) {
  const fields=text=>{
    const map=new Map()
    for(const line of text.split('\n')) {
      const i=line.indexOf('=')
      if(i<=0)continue
      const key=line.slice(0,i).trim().toLowerCase(),value=line.slice(i+1).trim()
      if(key&&value)map.set(key,value)
    }
    return map
  }
  const l=fields(a),r=fields(b)
  return uniq([...l.keys(),...r.keys()]).filter(k=>l.get(k)!==r.get(k)).map(k=>
    [k,l.get(k)||'—',r.get(k)||'—',l.has(k)&&r.has(k)?'Различие':'Нет поля'])
}
const mini3='DJI Mini 3',mini3p='DJI Mini 3 Pro',mini4='DJI Mini 4 Pro'
const extraParts=[
  ['Батарея Mini 3',mini3,mini3p,mini4],
  ['Батарея Mini 4 Pro',mini3p,mini4],
  ['Двусторонняя зарядная станция Mini 3',mini3,mini3p,mini4],
  ['DJI RC-N1',mini3,mini3p],['DJI RC',mini3,mini3p],
  ['DJI RC-N2',mini4],['DJI RC 2',mini4],['GL300C','DJI Phantom 3 Advanced','DJI Phantom 3 Professional']
]
const compatible=name=>extraParts.filter(x=>x.includes(name)).map(x=>x[0])
const temperatures=name=>name.startsWith('DJI Mini')?'−10…40 °C':'0…40 °C'
function weigh(name,extraCount,extraGrams) {
  const battery=({[mini3]:80.5,[mini3p]:80.5,[mini4]:77.9})[name]||365
  const isMini=name.startsWith('DJI Mini'),under=isMini&&name!==mini3
  const loaded=isMini?(under?249:248):1280
  return {loaded,under,battery,total:loaded+extraCount*battery+extraGrams}
}
function meeting(name,r) {
  const s=spec[name]
  const absent=[]
  if(r.needScreen&&!s[2].split(',').some(screen))absent.push('Пульт с экраном')
  if(r.needFold&&!name.startsWith('DJI Mini'))absent.push('Складной корпус')
  if(r.need4k&&!s[6].includes('4K'))absent.push('Видео 4K')
  if(r.needCold&&temperatures(name)[0]!=='−')absent.push('Работа при −10 °C')
  return absent
}
const remoteCodes={'RC-N1':'RC231','RC-N2':'RC151','RC':'RM330','RC 2':'RC331'}
function searchModels(list,term) {
  const q=short(term).replace(/мавик/g,'mavic').replace(/фантом/g,'phantom').replace(/мини/g,'mini')
    .replace(/эйр/g,'air').replace(/про/g,'pro').replace(/матриc|матр[ие]с/g,'matrice')
  return list.filter(m=>{
    const s=spec[m.name]
    const fields=[m.name,m.aliases||'',m.app]
    if(s)fields.push(...compatible(m.name),...s[1].split(','),...s[2].split(',').flatMap(k=>[k,remoteCodes[k]||'']))
    return fields.some(field=>short(field).includes(q))
  }).sort((a,b)=>Number(short(b.name).replace(/^dji/,'')===q)-Number(short(a.name).replace(/^dji/,'')===q))
}
const screen=rc=>['RC','RC 2'].includes(rc)
function required(rc,port='USB-C'){
  return ['Аппарат','Пульт '+rc,'Батарея','Зарядное устройство','Пропеллеры','microSD',
    ...screen(rc)?[]:['Телефон',(/^GL/.test(rc)?'USB-A → ':'Кабель пульта → ')+port]]
}
const fit = sizes => [180,86,10].map((n,i)=>Math.round((n-sizes[i])*10)/10)
const notesPage = {A:[13,12,11,10,9,8,7,0,6,5,4,3,2,1],P:[12,11,10,9,8,7,0,6,5,4,3,2,1]}
function editions(db,firmware) {
  const all=firmware.map(f=>{
    const key=refKey(f),d=db.packages[key]
    if(!d||d.sha!==f.bin)throw Error('Нужно обновить каталог и таблицу модулей вместе')
    return {...f,key,series:key[0],build:d.build,length:d.bytes,
      blocks:d.rows.map(([id,i])=>({id,...db.parts[i]}))}
  })
  for(const series of ['A','P'])all.filter(x=>x.series===series)
    .sort((a,b)=>versionCmp(a.version,b.version)).forEach((x,i)=>{x.page=notesPage[series][i]})
  return all
}
const bySeries = (pkgs,series) => pkgs.filter(p=>p.series===series).sort((a,b)=>versionCmp(a.version,b.version))
function period(pkgs,series,from,to) {
  return bySeries(pkgs,series).filter(p=>versionCmp(p.version,from)*versionCmp(p.version,to)<=0)
}
function requirements(x) {
  const last=x.version==='1.11.20'
  const rc={'1.8.80':'Требуется совместное обновление аппарата и пульта',
    '1.2.8':'Пульт с 1.2.7 можно пропустить','1.1.9':'Пульт с 1.1.8 можно пропустить'}[x.version]
  const ios={'1.11.20':'3.1.13','1.10.90':'3.1.0','1.9.60':'2.8.3','1.7.60':x.series==='A'?'2.7.1':'2.7.0',
    '1.6.40':'2.4.2','1.4.10':'2.2.0','1.3.20':'2.0.0','1.1.6':'Pilot 1.1.1'}[x.version]
  return {minAndroid:last?'3.1.6':'',minIOS:last?'3.1.12':'',rc,ios}
}
const topics={Камера:/фото|кадр|видео|запис|изображ|предпросмотр|hdr|снимк/i,Подвес:/подвес/i,
  Питание:/батар|питани/i,Моторы:/мотор|esc/i,Связь:/пульт|передач|связ/i,Навигация:/компас|waypoint|навигац|высот/i}
function notes(rows,query='',topic='',year='') {
  const found=new Map()
  for(const p of rows) {
    if(year&&!p.date.startsWith(year))continue
    const note=p.note+(['A-1.2.7','P-1.2.6'].includes(p.key)?' Various bug fixes.':'')
    for(const s of note.split(/(?<=\.)\s+/)) {
      if(topic&&!topics[topic].test(s))continue
      if(query&&!(numeric(query)?versionCmp(query,p.version)===0:s.toLowerCase().includes(query.toLowerCase())))continue
      if(!found.has(s))found.set(s,{text:s,versions:[],kind:/Various bug fixes/i.test(s)?'Причина не указана':/исправ|устран/i.test(s)?'Исправление':
        /добав|доступн/i.test(s)?'Новое':/нельзя|ограничен |требуется/i.test(s)?'Условие':'Изменение'})
      found.get(s).versions.push(p)
    }
  }
  return [...found.values()]
}
function instructions(p) {
  const steps=[]
  if(['1.1.8','1.1.9'].includes(p.version))steps.push('DJI рекомендовала эту версию для установки последующих обновлений')
  if(['1.1.6','1.1.8'].includes(p.version))steps.push('При потере связи повторите сопряжение с пультом')
  if(['1.9.60','1.6.40'].includes(p.version))steps.push('DJI рекомендует обновить все интеллектуальные батареи')
  if(p.version==='1.8.80')steps.push('Требуются обновления обоих устройств для сопряжения')
  if(p.version==='1.11.20')steps.push('Запишите настройки, в том числе высоту возврата и максимальную дальность',
    'Перезапустите аппарат и пульт после штатного обновления. При потере связи повторите сопряжение',
    'Сверьте настройки с сохранёнными значениями')
  return steps
}
function releaseMemo(p,installed,remote) {
  const r=requirements(p)
  return [p.name+' · '+p.version+' · '+p.date,noteURL(p),'Архив в базе · '+base(p),'Приложение при выпуске · '+(p.android||'неизвестно'),
    'Пульт · '+(r.rc||'нет данных'),'Установлены приложение '+(installed||'—')+' и пульт '+(remote||'—'),
    ...instructions(p).map((s,i)=>(i+1)+'. '+s),
    'Для поддержки','Соответствуют ли мои версии требованиям '+p.version+'?',
    'Какая версия пульта и какой штатный канал предусмотрены для этой ревизии?',
    'Перед обновлением проверьте актуальное руководство и соответствие модели.'].join('\n')
}
const regionalNotes=[
  ['Япония','Matrice 30','04.01.00.20','Добавлена поддержка Remote ID для Японии'],
  ['Япония','DJI AGRAS T100','01.50.05.01','Отдельная функция M+ отмечена только для Японии. Agras 9.7.733 без указания ОС'],
  ['Материковый Китай','Matrice 300 RTK','01.00.02.14','В прошивке пульта исправлена остановка DJI Pilot в материковом Китае']
]
const updateStates=[
  ['result: success','В текстовом отчёте указано успешное завершение'],
  ['Update Successful','Успешное завершение. Номер прошивки дополнительно проверьте в DJI GO'],
  ['Update Failed','Ошибка. При повторном сбое обратитесь в поддержку DJI'],
  ['Updated Failed','Такое написание также встречается в руководстве. Обновление не завершено'],
  ['D-DD','В сочетании с зелёным индикатором камеры означает завершение обновления аппарата'],
  ['Overall Status','Проверка версии в DJI GO через Camera View и System Status Bar']
]
const findMessage=term=>updateStates.filter(row=>row.some(text=>text.toLowerCase().includes(term.trim().toLowerCase())))
function classifyNotes(line) {
  return line.map(p=>{
    const n=notes([p])
    const counts=['Новое','Исправление','Условие','Причина не указана','Изменение'].map(kind=>n.filter(x=>x.kind===kind).length)
    return [p.version,...counts]
  })
}
const branch=x=>/beta|preview|experimental/i.test(x[2])?'Тестовая':'Без тестовой метки'
function snapshot(products) {
  if(!Array.isArray(products)||products.length>600)throw Error('Нужен массив каталога updates.json')
  const entries=products.flatMap(p=>{
    if(!p||typeof p.n!=='string'||!Array.isArray(p.h)||p.h.length>100)throw Error('Нужны название n и история h')
    return p.h.map(row=>{
      if(!Array.isArray(row)||row.length!==4||row.some(x=>typeof x!=='string'||x.length>1024))throw Error('Проверьте строку истории')
      const [date,version,text,url]=row
      return {name:p.n,date,version,text,url}
    })
  })
  if(entries.length>4000)throw Error('Максимум 4000 записей каталога')
  return entries
}
// Never open arbitrary addresses from imported data. Require known public locations.
function classifySnapshot(rows,curated) {
  const allowed=new Set(curated.map(x=>x.url))
  const notices=[]
  for(const x of rows) {
    if(!allowed.has(x.url)||!/^https:\/\/(?:www\.dji\.com|(?:dl|terra-1-g)\.djicdn\.com)\//.test(x.url))continue
    const withdrawn=/\b(?:firmware|release|update)\b[^.]{0,48}\b(?:has been withdrawn|was withdrawn|is withdrawn)\b|(?:релиз|обновление|прошивка)\s+отозван/i.test(x.text)
    const fixes=/\b(?:fixed|resolved|corrected)\b|исправлен|устран[её]н/i.test(x.text)
    const codes=fixes?Array.from(x.text.matchAll(/(?:error(?: code)?|код(?: ошибки)?)\s*[:#-]?\s*([A-Z0-9_-]{3,20})/gi),m=>m[1].toUpperCase()).filter(x=>/\d/.test(x)):[]
    if(withdrawn||codes.length)notices.push({...x,codes,withdrawn})
  }
  return notices
}
function compareSnapshot(oldRows,newRows) {
  const key=x=>JSON.stringify([x.name,x.version,x.date])
  const older=new Map()
  for(const x of oldRows) {
    const k=key(x)
    if(!older.has(k))older.set(k,[])
    older.get(k).push(x)
  }
  const add=[],edited=[],moved=[]
  for(const n of newRows) {
    const list=older.get(key(n))
    if(!list?.length){add.push(n);continue}
    const exact=list.findIndex(o=>o.text===n.text&&o.url===n.url)
    const [o]=list.splice(Math.max(0,exact),1)
    if(o.text!==n.text)edited.push({before:o,after:n})
    if(o.url!==n.url)moved.push({before:o,after:n})
  }
  return {add,edited,moved,gone:[...older.values()].flat()}
}
function translationPairs(a,b) {
  const toPoints=value=>{
    const map=new Map()
    value.split('\n').forEach((line,i)=>{
      const s=line.trim()
      if(!s)return
      const prefix=s.match(/^(\d+)[.)]\s*/)
      const key=prefix?Number(prefix[1]):i+1
      map.set(key,[map.get(key),s].filter(Boolean).join(' '))
    })
    return map
  }
  const left=toPoints(a),right=toPoints(b)
  return uniq([...left.keys(),...right.keys()]).sort((a,b)=>a-b).map(i=>[i,left.get(i)||'Пропуск',right.get(i)||'Пропуск'])
}
const roleNames={'0800':'Видео FPV · Professional','1300':'Пульт · видео','1400':'Контроллер GL300','1600':'Пульт · USB 1','1601':'Пульт · USB 2',
  '2000':'Пульт · FPGA 1','2001':'Пульт · FPGA 2','2002':'Пульт · FPGA 3','0100':'Обработка фото и видео','0101':'Загрузчик камеры','0305':'Загрузчик контроллера',
  '0306':'Программа контроллера','0400':'Подвес','1100':'Батарея · ревизия 1','1101':'Батарея · ревизия 2',
  '1500':'USB на плате OFDM','1700':'Нижняя камера','1701':'Дальномер','1900':'Конфигурация FPGA','0900':'Lightbridge'}
const role=id=>roleNames[id]||(/^120[0-3]$/.test(id)?'Регулятор ESC · '+id[3]:'Назначение не установлено')
const demos={'0100':'RAW','0101':'Карта','0400':'Угол','1700':'Оптика','1701':'Порог'}
const part=(pkg,id)=>pkg.blocks.find(x=>x.id===id)
const ids=pkgs=>uniq(pkgs.flatMap(p=>p.blocks.map(b=>b.id))).sort()
function deviceId(code) {
  if(!Number.isInteger(code)||code<0||code>255)throw Error('Требуется байт номера устройства')
  return String(code&31).padStart(2,'0')+String(code>>5).padStart(2,'0')
}
const mark=(a,b)=>!a&&!b?'':!a?'Добавлен':!b?'Убран':
  a.sha256===b.sha256?(a.version===b.version?'Совпадает':'Те же данные, новая версия'):
  a.version===b.version?'Данные изменены при той же версии':'Изменён'
function diff(a,b) {
  return ids([a,b]).map(id=>{
    const x=part(a,id),y=part(b,id)
    return {id,x,y,status:mark(x,y),delta:(y?.bytes||0)-(x?.bytes||0),equal:!!x&&x.sha256===y?.sha256}
  })
}
function history(rows,id) {
  const seen=new Map()
  let prev
  return rows.map(p=>{
    const b=part(p,id), changed=mark(prev,b)
    const back=b&&b.sha256!==prev?.sha256&&seen.get(b.sha256)
    if(b)seen.set(b.sha256,p.key)
    prev=b
    return {p,b,changed,back}
  })
}
function candidates(list,max) {
  return list.flatMap((a,i)=>list.slice(i+1).map(b=>({
    a,b,changes:diff(a,b).filter(d=>!d.equal).map(d=>d.id)
  }))).filter(t=>!max||t.changes.length<=Number(max)).sort((x,y)=>x.changes.length-y.changes.length)
}
function transitions(rows) {
  return rows.slice(1).map((p,i)=>({a:rows[i],b:p,changes:diff(rows[i],p).filter(c=>!c.equal).map(c=>c.id)}))
}
function checkTable(data) {
  if(!Array.isArray(data.blocks)||data.blocks.length>256||!Number.isSafeInteger(data.bytes)||data.bytes<1||
    !Number.isSafeInteger(data.header_bytes)||data.header_bytes<0||data.header_bytes>data.bytes)throw Error('Проверьте размер файла, заголовок и список blocks')
  if(data.count!==data.blocks.length)throw Error('Заявлено '+data.count+' записей, прочитано '+data.blocks.length)
  let end=data.header_bytes
  const blocks=data.blocks.map((b,i)=>{
    const invalid=msg=>{throw Error('Строка '+(i+1)+' · '+msg)}
    if(!b||typeof b.id!=='string'||!/^\d{4}$/.test(b.id))invalid('ожидается ID из четырёх цифр')
    if(typeof b.version!=='string'||!numeric(b.version))invalid('нет версии')
    if(!Number.isSafeInteger(b.start)||!Number.isSafeInteger(b.size)||b.size<=0||b.start+b.size>data.bytes)invalid('за границами файла')
    if(b.start<end)invalid('перекрытие или нарушен порядок смещений')
    const gap=b.start-end
    end=b.start+b.size
    return {id:b.id,version:b.version,start:b.start,size:b.size,gap}
  })
  return {bytes:data.bytes,header_bytes:data.header_bytes,count:data.count,blocks,tail:data.bytes-end}
}
function readReport(data,pkgs) {
  if(!data||typeof data!=='object')throw Error('Ожидается объект отчёта')
  if(data.count!=null)return checkTable(data)
  const known=pkgs.find(x=>x.bin===data.bin_sha256)
  if(!known||!Array.isArray(data.blocks))throw Error('Нужен count или известный отчёт анализатора с bin_sha256')
  if(data.bytes!==known.length||data.header_bytes!==66+52*known.blocks.length)throw Error('Размеры отличаются от базы')
  if(data.blocks.length!==known.blocks.length)throw Error('Неполный отчёт. Отсутствие записи не подтверждает удаление блока')
  let end=data.header_bytes
  const blocks=data.blocks.map((b,i)=>{
    const match=known.blocks[i]
    if(!b||match.id!==b.id||match.sha256!==b.sha256||match.version!==b.version||match.bytes!==b.size)
      throw Error('Строка '+(i+1)+' отличается от каталога, вывод об изменениях невозможен')
    const start=end
    end+=b.size
    return {...b,start}
  })
  if(end!==data.bytes)throw Error('Недостаточно информации о промежутках')
  return {...checkTable({...data,count:blocks.length,blocks}),origin:known.key}
}
function orderDiff(x,y) {
  const ids=rows=>{
    const counts=new Map()
    return rows.map(b=>{
      const next=(counts.get(b.id)||0)+1
      counts.set(b.id,next)
      return b.id+'·'+next
    })
  }
  const left=ids(x.blocks),right=ids(y.blocks)
  const common=left.filter(k=>right.includes(k))
  const visited=right.filter(k=>left.includes(k))
  return common.map((key,i)=>[key,left.indexOf(key)+1,right.indexOf(key)+1,visited[i]!==key?'Порядок изменён':'Сохранён'])
}
function readTable(bytes) {
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
  if(bytes.length<66||v.getUint32(0,true)!==0x12345678)return null
  const count=v.getUint16(44,true),header_bytes=v.getUint16(6,true)
  if(!count||count>256||header_bytes!==66+count*52)throw Error('Формат заголовка отличается от изученного P3')
  const blocks=[],pad=n=>String(n).padStart(2,'0')
  for(let i=64;i+52<=bytes.length&&blocks.length<count;i+=52) {
    const d=bytes[i],version=v.getUint32(i+4,true)
    blocks.push({id:deviceId(d),start:v.getUint32(i+8,true),size:v.getUint32(i+12,true),
      version:[pad(version>>>24),pad((version>>>16)&255),String(version&65535).padStart(4,'0')].join('.')})
  }
  if(count!==blocks.length)throw Error('Прочитано '+blocks.length+' из '+count+' записей')
  return checkTable({header_bytes,count,bytes:bytes.length,blocks})
}
const sampleTable = {header_bytes:12,bytes:100,count:3,blocks:[
  {id:'9900',version:'1.0',start:12,size:28},{id:'9900',version:'1.1',start:42,size:26},{id:'9901',version:'2.0',start:68,size:30}]}

// ZIP32 only. Read the directory first. Never materialise attachments on the filesystem.
const MiB=1024*1024, maxBytes=100*MiB, maxText=128*1024, maxEntries=256
const assertZip=(ok,msg='Повреждён заголовок ZIP')=>{if(!ok)throw Error(msg)}
function directory(data) {
  const size=data.length,v=new DataView(data.buffer,data.byteOffset,size)
  const u16=i=>v.getUint16(i,true),u32=i=>v.getUint32(i,true)
  let e=size-22
  while(e>=Math.max(0,size-65557)&&(u32(e)!==0x06054b50||e+22+u16(e+20)!==size))e--
  assertZip(e>=Math.max(0,size-65557),'ZIP обрывается или нет каталога')
  const count=u16(e+10),start=u32(e+16)
  assertZip(u16(e+4)===0&&u16(e+6)===0&&u16(e+8)===count,'Многотомный ZIP не поддерживается')
  assertZip(count<=maxEntries,'Нужно не более '+maxEntries+' вложений ZIP32')
  assertZip(start+u32(e+12)===e)
  const files=[],decoder=new TextDecoder()
  let off=start
  for(let i=0;i<count;i++) {
    assertZip(off+46<=e&&u32(off)===0x02014b50)
    const nameBytes=u16(off+28),next=off+46+nameBytes+u16(off+30)+u16(off+32)
    const local=u32(off+42),packed=u32(off+20),bytes=u32(off+24),flags=u16(off+8),method=u16(off+10)
    assertZip(next<=e&&nameBytes>0&&nameBytes<=1024&&u16(off+34)===0)
    assertZip(local+30<=start&&u32(local)===0x04034b50)
    assertZip(flags===u16(local+6)&&method===u16(local+8)&&u16(local+26)===nameBytes)
    const begin=local+30+nameBytes+u16(local+28)
    assertZip(begin+packed<=start&&bytes!==0xffffffff)
    const encoded=data.subarray(off+46,off+46+nameBytes)
    assertZip(encoded.every((v,k)=>v===data[local+30+k]),'Имена в заголовках ZIP различаются')
    const name=decoder.decode(encoded)
    files.push({name,index:i,begin,packed,bytes,flags,method,crc:u32(off+16)})
    off=next
  }
  assertZip(off===e)
  return files.map(f=>({...f,duplicate:files.some(x=>x!==f&&x.name===f.name)}))
}
const crcTable=Uint32Array.from({length:256},(_,i)=>{
  for(let j=0;j<8;j++)i=i&1?0xedb88320^(i>>>1):i>>>1
  return i
})
function crc32(data) {
  let c=-1
  for(let i=0;i<data.length;i++)c=crcTable[(c^data[i])&255]^(c>>>8)
  return (~c)>>>0
}
function abort(signal) {
  if(signal?.aborted)throw Error('Операция отменена')
}
async function unpack(source,f,limit,signal,progress=()=>{}) {
  assertZip(!(f.flags&1),'Зашифрованное вложение недоступно')
  assertZip(f.bytes<=limit,'Лимит распаковки '+limit+' байт')
  const packed=source.subarray(f.begin,f.begin+f.packed)
  let data
  if(f.method===0) {
    assertZip(f.bytes===f.packed)
    data=packed
  } else {
    assertZip(f.method===8,'Метод сжатия недоступен')
    let inflate
    try { inflate=new DecompressionStream('deflate-raw') }
    catch(_){throw Error('Для DEFLATE нужен современный Android System WebView. Можно выбрать готовый BIN')}
    const reader=new Blob([packed]).stream().pipeThrough(inflate).getReader()
    data=new Uint8Array(f.bytes)
    let pos=0
    try {
      for(;;) {
        abort(signal)
        const {done,value}=await reader.read()
        if(done)break
        assertZip(value.length<=f.bytes-pos,'Данные превышают заявленный размер ZIP')
        data.set(value,pos)
        pos+=value.length
        progress(pos,f.bytes)
      }
    } finally { await reader.cancel().catch(()=>{}) }
    assertZip(pos===f.bytes,'Неполное вложение ZIP')
  }
  abort(signal)
  assertZip(crc32(data)===f.crc,'CRC32 вложения не совпала. Проверьте целостность ZIP')
  return data
}
async function digest(data) {
  if(!globalThis.crypto?.subtle)throw Error('SHA-256 доступна только в защищённом контексте')
  const bytes=await globalThis.crypto.subtle.digest('SHA-256',data)
  return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')
}
async function readFile(file,signal,progress=()=>{}) {
  if(file.size>maxBytes)throw Error('Предел 100 МиБ. Для одного большого файла используйте обычную сверку в разделе «Версии»')
  if(!file.size)throw Error('Пустой файл')
  const length=file.size,time=file.lastModified,data=new Uint8Array(length)
  for(let pos=0;pos<length;pos+=MiB) {
    abort(signal)
    const piece=new Uint8Array(await file.slice(pos,pos+MiB).arrayBuffer())
    if(piece.length!==Math.min(length-pos,MiB)||file.size!==length||file.lastModified!==time)
      throw Error('Файл изменился при чтении. Повторите сверку')
    data.set(piece,pos)
    progress(pos+piece.length,length)
  }
  abort(signal)
  return data
}
async function recheckFile(file,bytes,signal) {
  if(file.size!==bytes.length)throw Error('Размер изменился, повторите проверку')
  for(let i=0;i<bytes.length;i+=MiB) {
    abort(signal)
    const piece=new Uint8Array(await file.slice(i,i+MiB).arrayBuffer())
    if(piece.length!==Math.min(bytes.length-i,MiB))throw Error('Повторное чтение неполно')
    for(let k=0;k<piece.length;k++)if(piece[k]!==bytes[i+k])throw Error('Изменение при чтении. Закройте другие приложения и проверьте файл заново')
  }
  abort(signal)
}
async function compareFiles(a,b,signal,progress=()=>{}) {
  if(a.size!==b.size)return 'Размеры различаются'
  for(let i=0;i<a.size;i+=MiB) {
    abort(signal)
    const [x,y]=await Promise.all([a,b].map(async f=>new Uint8Array(await f.slice(i,i+MiB).arrayBuffer())))
    abort(signal)
    if(x.length!==Math.min(MiB,a.size-i)||y.length!==x.length)throw Error('Проверьте доступ к файлам')
    for(let k=0;k<x.length;k++)if(x[k]!==y[k])return 'Первое отличие по смещению '+(i+k)+' байт'
    progress(i+x.length,a.size)
  }
  return 'Содержимое совпадает побайтно'
}
function format(data) {
  const sig=data.length>=4?new DataView(data.buffer,data.byteOffset,4).getUint32(0,true):0
  if([0x04034b50,0x06054b50].includes(sig))return 'ZIP'
  if(sig===0x12345678)return 'BIN'
  if(/^\s*(?:<!doctype\s+html|<html|<head|<body)/i.test(new TextDecoder().decode(data.subarray(0,512))))return 'HTML'
  return 'Файл'
}
const cleanName=name=>String(name).split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').slice(0,200)
const base=p=>cleanName(decodeURIComponent(p.url))
function identify(pkgs,hash,expected='',bytes=0,kind='') {
  const hit=pkgs.find(p=>p.bin===hash||p.zip===hash),target=pkgs.find(p=>p.key===expected)
  const type=hit?(hit.zip===hash?'ZIP':'BIN'):kind
  const knownLength=target&&(type==='ZIP'?target.bytes:type==='BIN'?target.length:0)
  const status=target&&target!==hit?'Не совпадает с '+expected:
    hit?'Совпадает с каталогом':'Неизвестный образец'
  return {hash,bytes,kind:type,status,key:hit?.key||'',zip:hit?base(hit):'',name:hit?.name||'',
    shortBy:knownLength>bytes?knownLength-bytes:0}
}
function manifest(text) {
  const entries=[]
  let skipped=0
  for(const line of text.split(/\r?\n/)) {
    if(!line.trim())continue
    const m=line.match(/^([a-fA-F0-9]{64}) [ *](.+)$/)
    if(m&&cleanName(m[2]))entries.push({hash:m[1].toLowerCase(),name:cleanName(m[2])})
    else skipped++
  }
  return {entries,skipped}
}
function reconcile(entries,received) {
  const rest=received.slice()
  const rows=entries.map(e=>{
    const i=rest.findIndex(r=>r.name===e.name&&r.hash===e.hash)
    if(i>=0)rest.splice(i,1)
    return {...e,ok:i>=0}
  })
  return {missing:rows.filter(x=>!x.ok),extra:rest,ok:rows.filter(x=>x.ok)}
}
const byHash=(rows,get)=> {
  const groups=new Map()
  rows.forEach(r=>{
    const hash=get(r)
    if(!hash)return
    if(!groups.has(hash))groups.set(hash,[])
    groups.get(hash).push(r)
  })
  return [...groups.values()]
}
const signatureNote='SHA-256 сверяет байты с локальной выборкой. Подпись DJI не проверялась. Совпадение не подтверждает совместимость.'
function receipt(r) {
  return [r.date,'База '+r.rev,'Выбранный эталон · '+(r.expected||'автопоиск'),
    ...[r,r.bin].filter(Boolean).map(f=>[f.kind,f.bytes+' байт',f.status,f.key,f.zip,f.hash].filter(Boolean).join(' · ')),
    signatureNote].join('\n')
}

// Small reproducible exercises on synthetic inputs. No device commands.
const f32=Math.fround
function wrap(degrees) {
  let d=degrees%360
  if(d>180)d-=360
  if(d< -180)d+=360
  return d
}
function encoder(sample) {
  const tau=f32(2*Math.PI),a=f32(f32(sample*f32(1/8191))*tau)
  return a>f32(Math.PI)?f32(a-tau):a
}
function lens(id,hi,lo) {
  const value=hi*256+lo
  return {value,name:({0:'Sunny',2:'Chicony',4:'Foxconn'})[id]||'Неизвестная камера',
    coefficient:id===2?2.68:id===4?2.82:2.70,
    warning:(id===2&&value!==124)||(id===4&&value!==282)}
}
const fov=(width,mm)=>2*Math.atan(width/(2*mm))*180/Math.PI
function simulateCard(present,codes,format) {
  if(!present)return {status:'Карты нет',attempts:0}
  for(let i=0;i<Math.min(codes.length,20);i++) {
    if(codes[i]===0)return {status:[7,11,12].includes(format)?'Код распознан':'Неизвестный формат',attempts:i+1}
  }
  return codes.length<20?{status:'Нет следующих ответов',attempts:codes.length}:{status:'Исчерпано 20 попыток',attempts:20}
}
function sound(value,quality,threshold) {
  const scaled=f32(f32(value)*1000),word=Math.trunc(scaled)
  return {scaled,word,pair:quality>threshold?[word,word]:[65535,0]}
}
function spread(rows,refs) {
  if(!rows.length)return null
  const axes=[0,1,2].map(i=>rows.map(r=>r[i]))
  const avg=axes.map(axis=>sum(axis)/axis.length),center=avg.map(Math.trunc)
  const totals=[0,0,0]
  let intSum=0,floatSum=0,first=null
  rows.forEach((r,index)=>{
    const squares=r.map((x,i)=>(x-center[i])**2)
    squares.forEach((x,i)=>{totals[i]+=x})
    const dist=squares.reduce((a,v)=>f32(a+f32(v)),0)
    intSum+=sum(squares)|0
    floatSum=Math.trunc(f32(f32(floatSum)+dist))
    if(!first&&intSum!==floatSum)first={at:index+1,intSum,floatSum}
  })
  return {avg,center,totals,median:axes.map(axis=>{
    const a=axis.slice().sort((x,y)=>x-y),n=a.length
    return (a[Math.floor((n-1)/2)]+a[Math.floor(n/2)])/2
  }),corrected:avg.map((x,i)=>f32(f32(f32(x)-f32(refs[i]))/65.5)),first,
    integer:Math.trunc(intSum/rows.length),float:Math.trunc(floatSum/rows.length)}
}
function readings(offset,noise,outlier) {
  return Array.from({length:150},(_,i)=>[offset+Math.round(noise*Math.sin(i*1.1))+(i===74?outlier:0),
    Math.round(noise*Math.cos(i)/2),Math.round(noise*Math.sin(i*2)/4)])
}
const level=(v,lo,hi)=>between((v-lo)/(hi-lo),0,1)
const weight=q=>1-(q*2-1)**6
function blend(weights,scores) {
  const total=sum(weights),minimum=Math.min(...scores)
  const winner=[1,2,0].find(i=>Math.abs(scores[i]-minimum)<1e-6)
  return {fallback:total<=0.1,weights:weights.map((w,i)=>total>0.1?w/total:Number(i===winner))}
}
function raw(frames,scores,cfa,lo,hi) {
  if(lo>=hi)throw Error('Уровень белого должен превышать чёрный')
  const pair=cfa===6||cfa===7?[0,3]:[1,2]
  const avgs=frames.map(r=>(r[pair[0]]+r[pair[1]])/2)
  const inputs=avgs.map((v,i)=>Math.floor(i===1?Math.min(v,12000):i===2?Math.max(v,5200):v))
  const base=inputs.map(v=>weight(level(v,lo,hi)))
  const {fallback,weights}=blend(base,scores)
  const factors=scores.map(s=>2**(Math.min(...scores)-s))
  const contributions=frames.map((r,i)=>r.map(v=>level(v,lo,hi)*weights[i]*factors[i]))
  const pixels=frames[0].map((_,k)=>Math.trunc(between(sum(contributions.map(r=>r[k]))*65534,1,65534)))
  return {avgs,pair,inputs,base,fallback,weights,contributions,pixels}
}
function exposurePlot(step,shift) {
  const values=[0.08,0.32,0.6]
  return [0,step,2*step].map((ev,k)=>{
    const rgb=values.map(value=>Math.round(Math.min(1,value*2**ev)*255))
    const brightness=Math.round(rgb[0]*0.2126+rgb[1]*0.7152+rgb[2]*0.0722)
    return {ev,rgb,brightness,start:8+k*shift}
  })
}
function histogram(data,lo,hi) {
  const bins=Array(16).fill(0)
  for(const x of data)bins[between(Math.floor(x*16/65536),0,15)]++
  return {bins,dark:data.filter(x=>x<=lo).length,bright:data.filter(x=>x>=hi).length}
}
const rawSample=[[1024,4000,6000,12000],[2048,8000,12000,15000],[4096,16000,16000,16383]]
function neighbourhood(grid,y,x) {
  return [-1,0,1].flatMap(dy=>[-1,0,1].map(dx=>grid[between(y+dy,0,grid.length-1)][between(x+dx,0,grid[0].length-1)]))
}
function smooth(grid) {
  if(grid.length<=2||grid[0].length<=2)return grid
  return grid.map((row,y)=>row.map((_,x)=>sum(neighbourhood(grid,y,x))/9))
}
function compareApps(a,b) {
  return {added:b.permissions.filter(p=>!a.permissions.includes(p)),removed:a.permissions.filter(p=>!b.permissions.includes(p)),
    common:a.permissions.filter(p=>b.permissions.includes(p))}
}
const terms=[
  ['ESC','Electronic Speed Controller','Регулятор оборотов'],['FPGA','Field Programmable Gate Array','Программируемая логическая матрица'],
  ['EFL','Effective Focal Length','Эффективное фокусное расстояние'],['CFA','Color Filter Array','Мозаика цветовых фильтров'],
  ['HDR','High Dynamic Range','Расширенный динамический диапазон'],['DNG','Digital Negative','Цифровой негатив'],
  ['VPS','Vision Positioning System','Система визуального позиционирования'],['RC','Remote Controller','Пульт управления'],
  ['SDK','Software Development Kit','Набор средств разработки'],['OFDM','Orthogonal Frequency Division Multiplexing','Мультиплексирование с ортогональным частотным разделением'],
  ['RTH','Return to Home','Возврат домой'],['BIN','Binary','Двоичный файл'],['APK','Android Package','Пакет приложения Android']
]
const reposUpdated={'Mobile-SDK-Android':'2024-10-24','Mobile-SDK-Android-V5':'2026-12-02',
  'Onboard-SDK':'2024-02-28','DJI-Cloud-API-Demo':'2025-04-10','RoboMaster-SDK':'2024-05-10'}
const apiCompare=[
  ['Модель','getModel()','ProductKey.KeyProductType'],
  ['Версия','getFirmwarePackageVersion()','ProductKey.KeyFirmwareVersion'],
  ['Камера · запись','Camera.setSystemStateCallback','CameraKey.KeyIsRecording'],
  ['Подвес · углы','Gimbal.setStateCallback','GimbalKey.KeyGimbalAttitude']
]
function apiDiff(left,right) {
  const parse=text=>{
    const rows=new Map()
    for(const line of text.split('\n')) {
      const s=line.trim()
      if(!s)continue
      const key=s.replace(/^@Deprecated\s+/i,'').replace(/\s+/g,' ')
      rows.set(key,/^@Deprecated\s+/i.test(s))
    }
    return rows
  }
  const a=parse(left),b=parse(right)
  return uniq([...a.keys(),...b.keys()]).flatMap(k=>{
    if(!b.has(k))return [[k,'Только в первом списке']]
    if(!a.has(k))return [[k,b.get(k)?'Добавлен, помечен устаревшим':'Добавлен']]
    return a.get(k)===b.get(k)?[]:[[k,b.get(k)?'Помечен устаревшим':'Пометка снята']]
  })
}
const components=[
  ['DJI-Cloud-API-Demo','main/LICENSE','Пример серверной интеграции','MIT · сохранить уведомление об авторстве и текст лицензии'],
  ['RoboMaster-SDK','master/LICENSE','Образовательная робототехника','Apache 2.0 · приложить лицензию, отметить правки, сохранить требуемые уведомления'],
  ['Onboard-SDK','master/License.txt','Работа бортового компьютера','MIT только для файлов из перечня. Для остальных частей проверить EULA'],
  ['Mobile-SDK-Android','master/LICENSE.txt','Android SDK 4'],['Mobile-SDK-Android-V5','dev-sdk-main/LICENSE.txt','Android SDK 5']
]
let rev='P3·27/489·1'
if(typeof module==='object'&&module.exports) {
  module.exports={deviceId,classifySnapshot,apiDiff,apiCompare,findMessage,classifyNotes,branch,regionalNotes,manualDiff,profile,cameras,goggles,recheckFile,descendants,traceEvidence,histogram,exposurePlot,readReport,orderDiff,candidates,compatible,weigh,meeting,snapshot,compareSnapshot,translationPairs,instructions,spec,searchModels,screen,required,fit,versionCmp,editions,bySeries,period,requirements,notes,role,ids,
    mark,diff,history,transitions,checkTable,readTable,sampleTable,directory,crc32,unpack,digest,format,identify,compareFiles,
    readFile,manifest,reconcile,receipt,byHash,cleanName,wrap,encoder,lens,fov,simulateCard,sound,spread,readings,weight,
    blend,raw,rawSample,neighbourhood,smooth,compareApps}
  return
}

// UI lives entirely inside #research. Render only the active tool.
const root=$('research'),panels=['Модули','Сверка','Выпуски','Комплект','Опыты','Архив']
const html=(rows,fn)=>rows.map(fn).join('')
const box=(title,body)=>`<article class="panel">${title?`<h3>${e(title)}</h3>`:''}${body}</article>`
const fold=(title,body,open=false)=>`<details ${open?'open':''}><summary>${e(title)}</summary>${body}</details>`
const item=(key,value)=>`<div class="rs-item"><span>${e(key)}</span><strong>${e(value)}</strong></div>`
const action=(act,label,id='',primary=false)=>`<button type="button" class="${primary?'action':''}" data-rs="${act}" data-key="${e(id)}">${e(label)}</button>`
const linkDJI=(title,url)=>btn('url',title,url,'text')
const groupUI=(...items)=>`<div class="rs-pair">${items.join('')}</div>`
const table=(headers,rows)=>`<div class="rs-scroll" tabindex="0"><table><thead><tr>${html(headers,v=>`<th>${e(v)}</th>`)}</tr></thead><tbody>${html(rows,r=>`<tr>${html(r,v=>`<td>${e(v)}</td>`)}</tr>`)}</tbody></table></div>`
const pick=(name,label,options,active)=>`<label>${e(label)}<select data-rfield="${name}">${html(options,x=>{
  const [value,text]=Array.isArray(x)?x:[x,x]
  return `<option value="${e(value)}" ${String(active)===String(value)?'selected':''}>${e(text)}</option>`
})}</select></label>`
const field=(name,label,value='',type='text',attrs='')=>`<label>${e(label)}<input data-rfield="${name}" value="${e(value)}" type="${type}" maxlength="150" ${attrs}></label>`
const fileUI=(name,label)=>`<label class="rs-file">${e(label)}<input data-rfile="${name}" type="file" accept="*/*" ${name==='package'?'multiple':''}></label>`
const checkUI=(name,text,on)=>`<label class="rs-check"><input type="checkbox" data-rfield="${name}" ${on?'checked':''}>${e(text)}</label>`
const textUI=(name,title,value='')=>`<label>${e(title)}<textarea data-rfield="${name}" rows="3" maxlength="2000">${e(value)}</textarea></label>`
const nfmt=n=>n.toLocaleString('ru-RU')
const delta=n=>(n>0?'+':'')+nfmt(n)
const saveTxt=str=>Sky.save('txt',str)
const stamp=()=>new Date().toISOString().slice(0,10)
const saved=key=>{const data=read('rs.'+key,[]);return Array.isArray(data)?data:[]}
const remember=(key,data)=>store('rs.'+key,data)
const S={tab:0,distribution:'',first:'A-1.11.20',second:'A-1.10.90',third:'',node:'0400',nodeB:'0100',series:'A',
  older:'1.10.90',newer:'1.11.20',query:'',topic:'',year:'',search:'',model:'',remote:'',port:'USB-C',parts:[],
  expected:'',tool:'Угол',appA:0,appB:16,medium:'',ht:160,wd:75,thick:9,kitName:'',claims:'',gloss:'',
  chart:'',ref:'',testLab:{},view:'',pkgQuery:'',onlyChanges:false,kitA:'',kitB:''}
let db,pkgs,busy=false,stop,report,layout,entries,otherFile,progressText='',listError='',reportError='',attachedText=''
const pkg=key=>pkgs.find(p=>p.key===key)
const pkgOpts=()=>pkgs.map(p=>[p.key,p.series+' · '+p.version])
const tabs=()=>`<div class="rs-tabs" role="group" aria-label="Разделы лаборатории">${html(panels,(label,i)=>`<button data-rs="tab" data-key="${i}" aria-pressed="${i===S.tab}">${label}</button>`)}</div>`
const render=()=>{
  if(!db)return
  root.innerHTML=`<div class="row"><h1>Лаборатория DJI</h1>${btn('home','Обзор','','text')}</div>${tabs()}<div id="rsContent">${[modulesUI,verifyUI,notesUI,kitsUI,labUI,archiveUI][S.tab]()}</div>`
}
window.researchView=async()=>{
  if(!S.model) {
    S.model=selected.name
    if(selected.name.endsWith('Professional')) {
      S.series='P'
      S.first='P-1.11.20'
      S.second='P-1.10.90'
    }
  }
  if(db)return render()
  root.innerHTML=box('Лаборатория DJI','<p>Читаю локальные таблицы…</p>')
  try {
    const data=await (await fetch('research-data.json')).json()
    pkgs=editions(data,firmware)
    if(globalThis.crypto?.subtle) {
      const hash=await digest(new TextEncoder().encode(JSON.stringify(firmware.map(x=>[x.zip,x.bin]))))
      rev='P3·27/489·'+hash.slice(0,12)
    }
    db=data
    render()
  } catch(_) {
    db=null
    root.innerHTML=box('Не удалось открыть локальные таблицы',action('retry','Повторить'))
  }
}

function noteURL(p) {
  return p.page?'https://dl.djicdn.com/downloads/phantom_3/20170706/Phantom+3+'+types[p.series]+'+Release+Notes.pdf#page='+p.page:
    'https://www.dji.com/newsroom/news/dji-releases-new-firmware-for-phantom-3-professional-advanced'
}
const noteLink=p=>linkDJI(p.version+(p.page?' · PDF с. '+p.page:' · DJI'),noteURL(p))
function planUI(t) {
  return `${t.origin?tag(t.origin+' · смещения рассчитаны по длинам непрерывных записей'):''}<p>Заголовок ${t.header_bytes} Б · ${t.count} записей · всего ${nfmt(t.bytes)} Б</p>
    <div class="rs-bar" role="img" aria-label="Шкала размещения блоков">${html(t.blocks,(b,i)=>`<span class="rs-t${i%3}" style="left:${100*b.start/t.bytes}%;width:${100*b.size/t.bytes}%"></span>`)}</div>
    ${table(['ID','Версия','Начало','Размер','Пробел до'],t.blocks.map(b=>[b.id,b.version,nfmt(b.start),nfmt(b.size),b.gap]))}
    <small>Смещения и размеры в байтах. Остаток после последнего блока ${t.tail} Б.</small>${action('exportLayout','Экспорт JSON') }`
}
function heatUI() {
  return html(['A','P'],s=>{
    const list=bySeries(pkgs,s)
    return `<h3>${types[s]}</h3><div class="rs-scroll" tabindex="0"><table class="rs-heat"><thead><tr><th>ID</th>${html(list,p=>`<th>${p.version}</th>`)}</tr></thead><tbody>
      ${html(ids(list),id=>`<tr><th>${id}</th>${html(history(list,id),({b,changed,back,p})=>{
        const key=!b?'·':back?'↩':changed==='Совпадает'?'=':changed==='Добавлен'?'+':'Δ'
        return `<td title="${p.key} · ${b?.version||'нет'}" class="${key==='Δ'?'rs-diff':''}">${key}</td>`
      })}</tr>`)}</tbody></table></div>`
  })+'<small>· нет записи, + впервые или после пропуска, = совпадает, Δ изменено, ↩ встречался ранее. Первая колонка задаёт исходную точку.</small>'
}
function dictionary(a) {
  const list=bySeries(pkgs,a.series),all=ids(pkgs),b=part(a,S.node),c=part(a,S.nodeB)
  const h=history(list,S.node),seen=h.filter(x=>x.b),moves=transitions(list),together=moves.filter(t=>t.changes.includes(S.node))
  const co=ids(list).filter(k=>k!==S.node).map(k=>[k,together.filter(t=>t.changes.includes(k)).length]).filter(r=>r[1]).sort((a,b)=>b[1]-a[1])
  return box('Справочник узлов',
    groupUI(pick('node','Идентификатор',all,S.node),pick('nodeB','Сравнить с',all,S.nodeB))+
    table(['Роль',a.key,'Байт'],[b,c].map((x,i)=>[role(i?S.nodeB:S.node),x?.version||'Нет записи',x?nfmt(x.bytes):'—']))+
    (seen.length?`<p>${seen[0].p.version} … ${seen.at(-1).p.version} · присутствует в ${seen.length} из ${list.length} пакетов ${types[a.series]}.</p>`:'<p>В этой серии запись отсутствует.</p>')+
    fold('История '+S.node,table(['Релиз','Версия узла','Наблюдение'],h.map(({p,b,changed,back},i)=>[p.version,b?.version||'—',back?'Возврат к '+back:i?changed:'Начало выборки']))+
      '<small>Изменение известно только в промежутке между доступными выпусками.</small>')+
    fold('Совместные изменения',`<p>Переходов в серии ${moves.length}. Из них с изменением, добавлением или исключением ${S.node} — ${together.length}.</p>`+
      table(['Узел','Вместе','Отдельно от него у '+S.node],co.map(([id,n])=>[id,n,together.length-n])))+
    fold('Соответствие номера из таблицы и ID',
      '<p>В изученном формате P3 младшие пять бит номера задают тип устройства, старшие три — индекс. Показываем только сопоставления, общие для таблиц выбранной пары. Другие форматы не объединяем.</p>'+
      table(['Байт P3','ID','Роль'],range(256).map(code=>[code,deviceId(code)]).filter(([,id])=>part(a,id)&&part(pkg(S.second),id))
        .map(([code,id])=>[code,id,role(id)])))+
    fold('Загрузчики и основные программы',fold('Плата MC',item('Загрузчик',part(a,'0305')?.version||'—')+item('Программа',part(a,'0306')?.version||'—'))+
      fold('Модуль камеры',item('Загрузчик',part(a,'0101')?.version||'—')+item('Обработка изображения',part(a,'0100')?.version||'—')))+
    fold('Связь с платами · Advanced',`${table(['Плата / ревизия','Группа ID','Условие'],[
        ['MC','0305 → 0306','Загрузчик и программа'],
        ['Подвес','0400 · 0100 · 0101','Механика и камера'],
        ['VPS','1700 · 1701','Изображение и ультразвук'],
        ['OFDM P01007.06','0900 · 1500 · 1900','Плата с Cyclone V'],
        ['OFDM P01007.08','Неизвестно','Состав не подтверждён'],
        ['OFDM P01007.14','1900 под вопросом','Artosyn']
      ])}<p>По справочнику сообщества o-gs, на плате MC загрузчик 0305 запускает основную программу 0306. 1100 и 1101 описывают варианты электроники одной батареи. Каналы ESC 1200–1203 не привязаны к положениям моторов.</p>
      <p>На OFDM P01007.06 с ПЛИС описаны 0900, 1500 и 1900. Для P01007.14 указан Artosyn. Применимость 1900 к конкретной плате требует проверки маркировки.</p>
      <p>Диагностические строки A-1.11.20 · выборка</p>
      ${table(['Узел','Строки'],[['0900','Fpga Boot · Fpga Cfg'],['1700','EFL read error · TempGyroDEV · TempAcceDEV'],['0400','record_enc'],['1701','System Init · System Initialized']])}`))
}
function modulesUI() {
  const a=pkg(S.first),b=pkg(S.second),c=pkg(S.third)
  const copies=byHash(a.blocks,x=>x.sha256)
  const changes=diff(b,a),common=changes.filter(x=>x.x&&x.y)
  const rows=bySeries(pkgs,a.series)
  const near=candidates(rows,S.chart)
  const same=period(pkgs,a.series,b.version,a.version)
  const stable=ids(same).filter(id=>same.every(p=>part(p,id)&&part(p,id).sha256===part(same[0],id)?.sha256))
  const triple=c?ids([a,b,c]).filter(id=>part(b,id)&&part(b,id).sha256===part(c,id)?.sha256&&part(a,id)?.sha256!==part(b,id).sha256):[]
  const diffRows=changes.filter(d=>!S.onlyChanges||!d.equal).sort((x,y)=>Math.abs(y.delta)-Math.abs(x.delta))
  const fields=a.blocks.map(x=>x.id)
  return box('Phantom 3 · 27 пакетов',
    '<p>A — Advanced, P — Professional. Выберите пакет и точку отсчёта.</p>'+
    groupUI(pick('first','Изучить',pkgOpts(),S.first),pick('second','Сравнить с',pkgOpts(),S.second))+
    cards([['Записей',a.blocks.length],['Разных блоков',copies.length],['Изменений',changes.filter(x=>!x.equal).length]])+
    `<p>${e(a.note)}</p>${noteLink(a)}${action('toNotes','Выпуски',a.key)}${action('toCheck','Проверить файл',a.key)}`)+
    box('Состав '+a.key,
      `<small>Версии и ID из таблицы. Роли по справочнику сообщества o-gs. Значок опыта относится к отдельному вычислению в A-1.11.20.</small>
       ${html(copies,group=>{
         const x=group[0],demo=a.key==='A-1.11.20'&&demos[x.id]
         return `<div class="rs-part"><div><b>${group.map(y=>y.id).join(' · ')}</b> ${tag(x.version)}</div>
           <p>${e(group.length===4?'Каналы ESC, 4 одинаковых блока':role(x.id))} · ${nfmt(x.bytes)} Б ${group.length>1?'× '+group.length:''}</p>
           ${demo?action('demo','Опыт · '+demo,demo):tag('Метаданные')}${fold('SHA-256',`<code>${x.sha256}</code>`)}</div>`
       })}
       ${action('inventory','Ведомость блоков') }${action('walk','Путь по 16 блокам')}`)+
    box('Что изменилось · '+b.key+' → '+a.key,
      `<p>Совпали ${common.filter(x=>x.equal).length} из ${common.length} общих ID. Одинаковые узлы не подтверждают взаимозаменяемость прошивок.</p>
      ${pick('third','Третий пакет',[['','Два выпуска'],...pkgOpts()],S.third)}
      ${c?item('Уникальны для '+a.key+' относительно пары',triple.join(', ')||'Нет расхождений'):''}
      ${checkUI('onlyChanges','Скрыть совпадения первой пары',S.onlyChanges)}
      ${table(['ID',b.key,a.key,...(c?[c.key]:[]),'Δ Б','Итог первой пары'],diffRows.map(d=>[d.id,d.x?.version||'—',d.y?.version||'—',
        ...(c?[part(c,d.id)?.version||'—']:[]),delta(d.delta),d.status]))}
      <small>В выборке 0800 встречается у ${pkgs.filter(x=>x.series==='P'&&part(x,'0800')).length} из 13 Professional и у ${pkgs.filter(x=>x.series==='A'&&part(x,'0800')).length} из 14 Advanced.</small>
      ${a.series===b.series?`<p>Без смены содержимого за ${same.length} выпусков · ${stable.join(', ')||'нет'}</p>`:''}
      <small>Порядок общих ID в отчётах ${fields.filter(id=>part(b,id)).join()===b.blocks.map(x=>x.id).filter(id=>fields.includes(id)).join()?'совпал':'отличается'}. Физические смещения видны при выборе BIN.</small>`)+
    dictionary(a)+box('Вся выборка',
      fold('Контейнеры Advanced и Professional',
         '<p>У всех 27 наблюдаемых ZIP внутри BIN. Остаток после вычитания длин блоков совпадает с длиной заголовка 66 + 52 × число записей. Это проверка согласованности размеров. Незнакомые файлы можно сверить по SHA-256.</p>'+
         table(['Пакет','Упаковка','BIN, байт','Остаток, байт'],pkgs.map(x=>[x.key,x.series==='A'?'ZIP · P3S':'ZIP · P3X',nfmt(x.length),x.length-sum(x.blocks.map(b=>b.bytes))])))+
      fold('Матрица · 489 записей',heatUI())+
      fold('Ближайшие выпуски · '+types[a.series],pick('chart','Изменилось не больше',[['','Все'],1,2,3,5,10],S.chart)+
        (near.length?html(near,t=>action('pair',t.a.version+' → '+t.b.version+' · '+t.changes.length,t.a.key+'|'+t.b.key)):'<p>Нет таких переходов.</p>'),!!S.chart))+
    box('Таблица разделов',`<p>Откройте JSON SkyShelf или results.json анализатора Advanced 1.11.20 без BIN. Повторный импорт сравнит порядок общих записей.</p>${fileUI('layout','Открыть отчёт JSON')}${action('example','Учебная таблица')}${listError?tag(listError,true):''}${layout?planUI(layout):''}${layout&&previousTable?table(['ID · копия','Было','Стало','Порядок'],orderDiff(previousTable,layout)):''}`)
}

let snapshotResult,previousTable,batch=[],attached=[],held
const viewResult=f=>`<div class="rs-part">${tag(f.kind)}${tag(f.status,!f.key||f.status.startsWith('Не'))}
    <p>${e(f.name)} ${e(f.key)} · ${nfmt(f.bytes)} Б</p>
    ${f.zip?item('Архив по SHA-256',f.zip):''}${f.shortBy?tag('До ожидаемой длины не хватает '+nfmt(f.shortBy)+' Б',true):''}
    ${f.kind==='HTML'?'<p>Получена веб-страница. Проверьте ссылку на файл.</p>':''}
    <code>${f.hash}</code>${action('clip','Копировать SHA-256',f.hash)}${f.key?action('showPkg','Состав пакета',f.key):''}</div>`
function resultUI(r) {
  const bins=attached.filter(x=>/\.bin$/i.test(x.name))
  const ref=S.ref.replace(/\s/g,'').toLowerCase()
  return box('Результат · '+r.local,
    `<small>${e(signatureNote)} База ${e(r.rev)}.</small>${r.rechecked?tag('Повторно прочитан без различий'):''}${viewResult(r)}${r.bin?viewResult(r.bin):''}
    ${r.bin?.nameCheck?item('Серия по имени',r.bin.nameCheck):''}${r.bin?.key==='A-1.11.20'?'<p>У Advanced 1.11.20 внутри P3A_FW штатно находится P3S_FW. Название файла само по себе не определяет модель.</p>':''}
    ${r.bin?.key&&r.key&&r.key!==r.bin.key?tag('ZIP и BIN соответствуют разным пакетам',true):''}
    ${bins.length>1?tag('Несколько BIN. Выберите запись по номеру',true):''}
    ${attached.length?fold('Вложения · '+attached.length,html(attached,x=>{
      const type=/\.bin$/i.test(x.name)?'bin':/\.(txt|md)$/i.test(x.name)?'txt':''
      return `<div class="rs-part">№ ${x.index+1} · ${e(x.name)} · ${nfmt(x.bytes)} Б ${x.duplicate?tag('Имя повторяется',true):''}${type?action(type,type==='bin'?'Проверить BIN':'Показать текст',x.index):''}</div>`
    }),bins.length>1):''}
    ${attachedText?`<pre>${e(attachedText)}</pre>`:''}${r.layout?fold('Структура BIN',planUI(r.layout)):''}
    ${field('ref','Вставьте SHA-256 для сравнения',S.ref)}
    ${ref?tag(!/^[a-f0-9]{64}$/.test(ref)?'Нужно 64 шестнадцатеричных знака':ref===r.hash?'Совпадает с файлом':ref===r.bin?.hash?'Совпадает с BIN':'Другая сумма',ref!==r.hash&&ref!==r.bin?.hash):''}
    <div class="actions">${action('receipt','Квитанция без личных имён')}${action('unload','Закрыть файл')}</div>`)
}
function ledgerUI() {
  const log=saved('log')
  const once=[...new Map(log.map(x=>[x.medium+'\n'+x.local,x])).values()]
  const sameInside=byHash(once,x=>x.bin?.hash).filter(g=>g.length>1)
  const matches=entries?reconcile(entries.entries,once.map(x=>({hash:x.hash,name:x.local}))):null
  return box('Локальная ведомость',
    `<p>Храним последние 80 завершённых сверок и имена файлов на этом устройстве. Сами файлы не сохраняются. Ярлык и имя определяют один экземпляр.</p>
     ${fileUI('manifest','Импорт SHA256SUMS · до 128 КиБ')}
     <small>При проверке папки на ПК выбираются локальные файлы. В Android отметьте до 12 файлов вручную.</small>
     ${typeof Sky.printSheet==='function'?'':'<label>Папка на ПК<input type="file" data-rfile="folder" webkitdirectory multiple></label>'}
     ${matches?`<p>Совпало ${matches.ok.length}, пропущено строк ${entries.skipped}.</p>${item('Нет совпадения',matches.missing.map(x=>x.name).join(', ')||'—')}${item('Лишние',matches.extra.map(x=>x.name).join(', ')||'—')}`:''}
     ${log.length?`<div class="actions">${action('sums','SHA256SUMS')}${action('sheet','Ведомость TXT')}${action('printLog','Печать или PDF')}${action('resetLog','Очистить')}</div>
       ${html(sameInside,g=>item('Одинаковый SHA-256 вложений',g.map(x=>x.local).join(' · ')))}
       ${html(once.reverse(),x=>{
         const records=log.filter(r=>r.medium===x.medium&&r.local===x.local)
         const first=records.find(r=>r.hash!==records[0].hash)
         return fold([x.medium,x.local].filter(Boolean).join(' · '),`${first?tag('Первое изменение '+first.date,true):''}${html(records,r=>
           `<small>${e(r.date)} · ${e(r.status)} ${r.rev!==rev?tag('Новая база, повторите сверку',true):''}</small><code>${e(r.hash)}</code>`)}
           ${action('oldReceipt','Квитанция',log.lastIndexOf(x))}`)
       })}`:'<small>Пока нет записей.</small>'}`)
}
let coverageHTML
function coverageUI() {
  if(coverageHTML)return coverageHTML
  const coverage=products.filter(x=>x.h.length>0).map(x=>{
    const count=x.h.filter(row=>pkgs.some(p=>short(p.name)===short(x.n)&&numeric(row[1])&&versionCmp(p.version,row[1])===0)).length
    return [x.n,count+' / '+x.h.length,Math.round(100*count/x.h.length)+'%']
  }).sort((x,y)=>parseInt(y[2])-parseInt(x[2]))
  coverageHTML=fold('Покрытие SHA-256 в центре загрузок','<small>По названию и версии среди всех записей встроенного updates.json. Некоторые исторические выпуски не входят в этот список.</small>'+
    table(['Серия','Есть эталон','Доля'],coverage))
  return coverageHTML
}
function verifyUI() {
  return box('Сверка файлов',
    `<p>Локально, без записи в прошивку. В базе по 14 выпусков Advanced и 13 Professional, у всех есть обе суммы. Для первой сверки достаточно ZIP или BIN.</p>
      ${!busy?pick('expected','С чем сравнить',[['','Определить по SHA-256'],...pkgOpts()],S.expected)+
      field('medium','Ярлык носителя по желанию',S.medium)+
      checkUI('recheck','Перечитать и сравнить байты при сверке',S.recheck)+
      fileUI('package','Выбрать файлы')+`<small>До 100 МиБ на файл и на распакованный BIN. ZIP32 без пароля, до 256 вложений. Вложенный BIN проверяется автоматически, если он один.</small>`:
      `<p role="status" id="rsProgress">${e(progressText)}</p>${action('cancel','Остановить')}`}
      ${reportError?`<p role="alert" class="rs-warning">${e(reportError)}</p>`:''}
      ${!busy?coverageUI():''}${batch.length>1?fold('Очередь · '+batch.length,html(batch,x=>item(x.name,x.result)),true):''}`)+
    (!busy&&report?resultUI(report):'')+
    (!busy?box('Побайтовое сравнение',`<p>Читаем по 1 МиБ без распаковки. ${otherFile?'Первый файл · '+e(cleanName(otherFile.name)):''}</p>${fileUI('compareA','Первый файл')}${otherFile?fileUI('compareB','Второй файл'):''}${S.comparison?item('Результат',S.comparison):''}`)+ledgerUI()+
    box('Как понимать результат',fold('Примеры',
      '<p>Обе суммы совпали с A-1.11.20. Контейнер и BIN соответствуют образцу.</p><p>Изменено сжатие. ZIP неизвестен, но совпадение BIN видно независимо.</p><p>Обе суммы неизвестны. Сведений для подтверждения нет. Если выбран эталон, отдельно показываем несовпадение с ним.</p>')):'')
}
function progress(pos,total) {
  const node=$('rsProgress')
  progressText='Прочитано '+nfmt(pos)+' из '+nfmt(total)+' Б'
  if(node)node.textContent=progressText
}
function releaseFile() {
  report=null
  attached=[]
  held=null
  attachedText=''
  S.ref=''
}
async function inspect(file,signal) {
  releaseFile()
  const data=await readFile(file,signal,progress)
  const hash=await digest(data)
  abort(signal)
  if(S.recheck)await recheckFile(file,data,signal)
  const type=format(data)
  const r={...identify(pkgs,hash,S.expected,file.size,type),date:new Date().toISOString(),local:cleanName(file.name),
    rev,rechecked:!!S.recheck,expected:S.expected,medium:S.medium.trim().slice(0,80)}
  if(type==='ZIP') {
    attached=directory(data)
    held=data
    const bins=attached.filter(x=>/\.bin$/i.test(x.name))
    report=r
    if(bins.length===1)await inspectBin(bins[0],signal)
    return
  } else if(type==='BIN')r.layout=readTable(data)
  report=r
}
async function inspectBin(entry,signal) {
  const data=await unpack(held,entry,maxBytes,signal,progress)
  const hash=await digest(data)
  abort(signal)
  const bin=identify(pkgs,hash,report.expected||report.key,data.length,'BIN')
  const code=cleanName(entry.name).match(/^P3([ASXP])_FW/i)
  const actual=(bin.key||report.key).slice(0,1)
  if(code&&actual)bin.nameCheck=code[1].toUpperCase()===(actual==='A'?'S':'X')?'Префикс BIN ожидаемый':'Префикс BIN отличается от образцов этой серии'
  const layout=readTable(data)
  report={...report,bin,layout}
}
function logRecord() {
  const {layout:ignored,...record}=report
  if(!remember('log',[...saved('log'),record].slice(-80)))throw Error('Не удалось сохранить запись. Освободите место в журнале')
}
const failMsg=err=>err?.name==='NotReadableError'||err?.name==='NotFoundError'?'Не удалось прочитать файл. Проверьте доступ к носителю':err.message||'Ошибка чтения'
async function runInspect(fn) {
  if(busy)return
  busy=true
  stop=new AbortController()
  reportError=''
  progressText='Чтение…'
  render()
  try { await fn(stop.signal) }
  catch(err) {
    if(stop.signal.aborted)releaseFile()
    reportError=failMsg(err)
  } finally { busy=false;stop=null;render() }
}
async function filesChanged(mode,files) {
  if(!files.length||busy)return
  const f=files[0]
  if(mode==='package'||mode==='folder') {
    batch=[]
    return runInspect(async signal=>{
      for(const file of files) {
        try {
          await inspect(file,signal)
          abort(signal)
          logRecord()
          reportError=''
        } catch(err) {
          abort(signal)
          reportError=failMsg(err)
        }
        batch.push({name:cleanName(file.name),result:reportError||report.status})
      }
    })
  }
  if(mode==='compareA'){otherFile=f;S.comparison='';return render()}
  if(mode==='compareB')return runInspect(async signal=>{
    S.comparison=''
    S.comparison=await compareFiles(otherFile,f,signal,progress)
    if(S.comparison.includes('побайтно'))S.comparison+=' · вторая копия занимает '+nfmt(f.size)+' Б, если это два разных файла'
  })
  listError=''
  reportError=''
  try {
    if(mode==='snapshot') {
      if(f.size>MiB)throw Error('Каталог больше 1 МиБ')
      const embedded=snapshot(products),incoming=snapshot(JSON.parse(await f.text()))
      const diff=compareSnapshot(embedded,incoming)
      diff.notices=classifySnapshot(incoming,embedded)
      snapshotResult=diff
      const edits=saved('revisions')
      for(const d of diff.edited) {
        if(edits.some(x=>x.name===d.before.name&&x.date===d.before.date&&x.version===d.before.version&&x.updated===d.after.text))continue
        edits.unshift({name:d.before.name.slice(0,160),date:d.before.date,version:d.before.version,previous:d.before.text,
          updated:d.after.text,checked:stamp()})
      }
      remember('revisions',edits.slice(0,80))
      S.snapOpen=true
      render()
      return
    }
    if(f.size>maxText)throw Error('Предел текстового отчёта 128 КиБ')
    const value=await f.text()
    if(mode==='manifest')entries=manifest(value)
    if(mode==='layout') {
      const next=readReport(JSON.parse(value),pkgs)
      previousTable=layout
      layout=next
    }
    if(mode==='knowledge')importClaims(JSON.parse(value))
  } catch(err) {
    const message=err instanceof SyntaxError?'Проверьте формат JSON':failMsg(err)
    if(mode==='layout'){listError=message+' · показана последняя корректная таблица'}
    else if(['knowledge','snapshot'].includes(mode))toast(message)
    else {entries=null;reportError=message}
  }
  render()
}

const dateText=x=>x.build.replace('T',' ').replace('Z',' UTC')
// A package listed in one country's download centre does not imply
// an OTA offer elsewhere, or even for every device in that country.
const markets=[['','Все подтверждённые публикации'],['FR','Франция'],['RU','Россия'],['US','США'],['JP','Япония'],['CA','Канада'],['GB','Великобритания'],['DE','Германия']]
function publication(x) {
  const variant={'A-1.11.20':'adv','P-1.11.20':'pro'}[x.key]
  if(!variant || (S.distribution && S.distribution!=='FR'))
    return item('Регион загрузки','Нет подтверждённой публикации в выборке')
  return item('Регион загрузки','Франция · ZIP в каталоге DJI от 6 июля 2017 г.')+
    linkDJI('Источник · DJI France','https://www.dji.com/fr/downloads/products/phantom-3-'+variant)
}
function notesUI() {
  const line=bySeries(pkgs,S.series)
  const range=period(pkgs,S.series,S.older,S.newer)
  const opts=line.map(x=>x.version)
  const list=notes(range,S.query.trim(),S.topic,S.year)
  const hits=uniq(list.flatMap(n=>n.versions)).sort((a,b)=>versionCmp(a.version,b.version))
  const unread=saved('read')
  const earliest=hits.find(x=>!unread.includes(x.key))
  const kit=saved('kits').filter(x=>/Phantom 3/.test(x.model))
  return box('Официальные выпуски Phantom 3',
    `<p>Сравнение включает границы периода. Сводки по доступным примечаниям DJI, без гарантии полноты архива. Номер с пропуском не доказывает потерю файла.</p>
    ${pick('series','Только эта модификация',Object.entries(types),S.series)}
    ${kit.length?html(kit,k=>action('kitNotes',k.title,k.model)):''}
    ${groupUI(pick('older','От версии',opts,S.older),pick('newer','До версии',opts,S.newer))}
    ${groupUI(pick('topic','Узел',[['','Все'],...Object.keys(topics)],S.topic),pick('year','Опубликовано',[['','Любой год'],...uniq(line.map(x=>x.date.slice(0,4)))],S.year))}
    ${field('query','Слово или версия',S.query,'search')}
    <div class="actions">${action('allNotes','Вся история')}${action('exportNotes','Сводка TXT')}</div>
    ${pick('distribution','Регион центра загрузок',markets,S.distribution)}
    <small>В хронологии указаны публикации пакетов для выбранного региона. Сверка 01.01.2027. Выдачу на конкретный аппарат и актуальность версии проверьте в DJI. При открытии ссылки сайт может сменить регион.</small>
    ${btn('updates','Все серии DJI','','text')}`)+
    box('Упоминания · '+list.length,
      (hits.length?`<p>Первое в этом диапазоне · ${hits[0].date}, ${hits[0].version}</p>`:'<p>Уточните запрос или расширьте период.</p>')+
      html(uniq(list.map(x=>x.kind)),type=>tag(type+' · '+list.filter(x=>x.kind===type).length))+
      html(list,n=>`<div class="rs-part">${tag(n.kind,n.kind==='Условие'||n.kind==='Причина не указана')}${e(n.text)}
       <small>${n.versions[0].date} · ${n.versions.map(x=>x.version).join(', ')}</small>${noteLink(n.versions[0])}</div>`))+
    (hits.some(x=>x.version==='1.5.30')?box('Объявление DJI · 25 ноября 2015',
      tag('Связь по модели и версии')+'<p>Для обеих модификаций Phantom 3 версия 1.5.30 описана в отдельной новости. Android 2.4.1 относится к этой публикации.</p>'+
      linkDJI('Открыть сообщение',noteURL(hits.find(x=>x.version==='1.5.30')))):'')+
    box('Хронология и требования',
      `<p>Время сборки взято из заголовка BIN. Номер приложения в день выпуска может превышать обязательный минимум. «—» означает, что в сводке данных нет.</p>
      ${groupUI(field('goVersion','Ваша GO для Android',S.goVersion),field('rcVersion','Версия пульта',S.rcVersion))}
      ${html(hits,x=>{
        const r=requirements(x),input=(S.goVersion||'').trim(),done=unread.includes(x.key)
        const invalid=input&&!numeric(input)
        return fold(x.version+' · '+x.date+(done?' ✓':''),item('Публикация',x.date)+item('Сборка',dateText(x))+publication(x)+
          item('Android при выпуске',x.android||'—')+item('iOS при выпуске',r.ios||'—')+
          item('Минимум GO',r.minAndroid?'Android '+r.minAndroid+' · iOS '+r.minIOS:'—')+
          item('Пульт',r.rc||'Минимум неизвестен')+
          (r.minAndroid?`<p>${tag('Предупреждение DJI',true)} При старой версии, отсутствии подключения или входа действуют ограничения 30 м по высоте и 50 м по дальности.</p>
            ${input?tag(invalid?'Пример ввода · 3.1.6':versionCmp(input,r.minAndroid)<0?'GO для Android ниже минимума':'Минимум GO для Android соблюдён',!!invalid||versionCmp(input,r.minAndroid)<0):''}
            `:'')+
          (instructions(x).length?'<ol>'+html(instructions(x),s=>'<li>'+e(s)+'</li>')+'</ol>':'')+
          action('memo','Памятка и вопросы TXT',x.key)+
          fold('Источник ZIP · архив DJI','<code>'+e(x.url)+'</code><small>Ссылка из исторического набора. Доступность сегодня и способ обновления своего устройства проверьте на портале DJI.</small>')+
          noteLink(x)+action('read',done?'Пометить непрочитанным':'Прочитано',x.key)+action('showPkg','Открыть модули',x.key),x===earliest)
      })}`)+
    extraNotesUI(line)+
    box('Проверка документов',fold('История компонентов',table(['Пакет','Дата','Android','iOS','Пульт'],line.map(x=>
      [x.version,x.date,x.android||'—',requirements(x).ios||'—',requirements(x).rc||'—'])))+
      fold('Сравнить переводы примечаний',
      `<p>Вставьте по пункту на строку. Нумерация «1.» и «2)» помогает обнаружить пропуск. Смысл текста не проверяется.</p>
      ${textUI('original','Оригинал',S.original)}${textUI('translation','Перевод',S.translation)}${action('translation','Сопоставить')}
      ${table(['№','Оригинал','Перевод'],translationPairs(S.original||'',S.translation||''))}`,S.translateOpen)+
      fold('Сравнить снимки центра загрузок',snapshotUI(),S.snapOpen))+
    updateJournal()
}
function extraNotesUI(line) {
  const z=products.find(x=>x.n==='Zenmuse Z15')
  const region=S.region||'Япония'
  const show=regionalNotes.filter(r=>r[0]===region)
  return box('Как читать примечания',
    fold('Изменения по каждому выпуску',table(['Версия','Новое','Исправлено','Ограничения','Без причины','Прочее'],classifyNotes(line))+
      '<small>Считаются пункты локальной русской сводки, один пункт может объединять несколько связанных изменений. Разметка по словам «добавлено», «исправлено», «нельзя» приблизительна.</small>')+
    fold('Сообщения Phantom 3',
      field('message','Фраза из отчёта или звук',S.message,'search')+
      table(['Сигнал','Значение'],findMessage(S.message||''))+
      linkDJI('Руководство DJI v1.4','https://dl.djicdn.com/downloads/phantom_3/User%20Manual/Firmware_Update_Guide_en_v1.4_.pdf'),S.msgOpen)+
    fold('Региональные изменения других серий',
      pick('region','Регион примечания',uniq(regionalNotes.map(x=>x[0])),region)+
      html(show,([,,version,text],i)=>{
        const label=show[i][1],row=products.find(p=>p.n===label)?.h.find(x=>x[1]===version)
        return row?`<p>${e(text)}</p>${linkDJI(label+' · '+version+' · '+row[0],row[3])}`:''
      })+'<p>Регион действия функции не подтверждает доступность пакета в магазине. Версия без указанной платформы остаётся общей.</p>',S.regionOpen)+
    (z?fold('Публикации Zenmuse Z15',
      checkUI('includeTest','Показать и официальные тестовые версии',S.includeTest)+
      table(['Дата','Версия в документе','Ветка'],z.h.filter(h=>S.includeTest||branch(h)!=='Тестовая').map(h=>[h[0],h[2],branch(h)]))+
      linkDJI('История Z15',z.h[0][3]),S.branchOpen):''))
}
function snapshotUI() {
  const following=saved('following')
  const list=products.map(p=>p.n)
  const watched=list.includes(S.watch)?S.watch:list[0]
  const file=fileUI('snapshot','Новый updates.json · до 1 МиБ')
  const controls=fold('Последние правки · до 80',table(['День импорта','Публикация','Встроено','В файле'],
    saved('revisions').map(x=>[x.checked,x.name+' '+x.version+' · '+x.date,x.previous,x.updated]))+
    action('resetEdits','Очистить правки'))+pick('watch','Следить за серией',list,watched)+action('watch',following.includes(watched)?'Убрать подписку':'Подписаться',watched)+
    item('Мои серии',following.join(', ')||'—')+'<p>Сравниваем встроенный каталог с выбранным JSON локально. Подписка проверяется при импорте, без сетевых запросов.</p>'+file
  if(!snapshotResult)return controls
  const {add,edited,moved,gone,notices}=snapshotResult
  const describe=x=>x.name+' '+x.version+' · '+x.date
  const marked=notices.filter(n=>!S.errorCode||n.withdrawn||n.codes.includes(S.errorCode.trim().toUpperCase()))
  return controls+field('errorCode','Код ошибки из примечаний импорта',S.errorCode,'search')+
    '<small>Сопоставляем явные упоминания отзыва или исправления кода ошибки в импортированном тексте с известными ссылками. Проверьте формулировку в документе DJI.</small>'+
    (marked.length?html(marked,n=>`<div class="rs-part">${tag(n.withdrawn?'Упомянут отзыв, нужна сверка':n.codes.join(', '),n.withdrawn)}${linkDJI(describe(n),n.url)}<p>${e(n.text)}</p></div>`):'<p>Совпадений нет.</p>')+
    item('Новые в подписках',add.filter(x=>following.includes(x.name)).map(describe).join(', ')||'—')+
    table(['Устройство','Событие'],[...add.map(x=>[describe(x),'Добавлено']),...gone.map(x=>[describe(x),'Нет в новом файле'])])+
    table(['Редакция','Было','Стало'],edited.map(x=>[describe(x.after),x.before.text,x.after.text]))+
    table(['Адрес изменился','Старый','Новый, не проверен'],moved.map(x=>[describe(x.after),x.before.url,x.after.url]))
}
function updateJournal() {
  const history=saved('versions')
  return box('Личная история версий',fold('Подтверждённое обновление · '+history.length,
    pick('checkedPkg','Подтверждённый выпуск',pkgOpts(),S.checkedPkg||S.series+'-'+S.newer)+
    groupUI(field('checkedDay','Дата сверки',S.checkedDay||stamp(),'date'),field('howChecked','Способ проверки',S.howChecked))+
    textUI('before','Настройки до, по одной на строку',S.before)+textUI('after','После, в том же порядке',S.after)+
    action('logUpdate','Записать')+html(history,x=>fold(x.pkg+' · '+x.date,
      item('Проверено',x.how)+table(['До','После'],x.changes)))+
    (history.length?action('eraseUpdates','Очистить историю'):''),S.historyOpen))
}
function kitRows(name) {
  const s=spec[name]
  return [s[1],s[2],s[3],s[4],s[5],s[6],'JPEG, DNG',
    name===mini3?'12/48 Мп, интервал':name===mini3p||name===mini4?'12/48 Мп, серия, AEB':'12 Мп, серия, AEB',
    name.includes('Mini')?'1/1,3″ · 24 мм экв., f/1,7':'1/2,3″ · 20 мм экв., f/2,8',temperatures(name)]
}
const titles=['Коды для поиска','Пульты','Габариты, мм','Взлётная масса','Карты microSD','Видео','Фото','Режимы','Оптический формат и объектив','Аппарат и пульт']
const mobileURL={'DJI GO':'dji-go-3','DJI GO 4':'dji-go-4','DJI Fly':'dji-fly'}
const modelPDF=name=>'https://www.dji.com/downloads/products/'+spec[name][0]
const kitText=k=>[k.code,k.model,'Пульт '+k.rc,...k.parts.map(x=>'✓ '+x),...required(k.rc,k.port).filter(x=>!k.parts.includes(x)).map(x=>'Нужно · '+x),modelPDF(k.model)].join('\n')
function caseUI(name,other,rc) {
  const acc=extraParts[Number(S.accessory)||0]
  const retained=compatible(name).filter(x=>compatible(other).includes(x))
  const replace=compatible(name).filter(x=>!retained.includes(x))
  const extra=between(Number(S.massExtra)||0,0,50000),spare=between(Math.trunc(Number(S.spares)||0),0,24)
  const weight=weigh(name,spare,extra)
  const estimate=between(Number(S.cost)||0,0,1e7)
  const q=spec[name][1].split(',')[0]
  const placement=[mini3,mini3p].includes(name)?graph('Вид сзади Mini 3, серийный номер на верхней стороне батарейного отсека',
    `<path d="M20 35 L60 8 H141 L180 35 V80 H20Z" fill="#334f56"/>
      <rect x="44" y="27" width="112" height="46" rx="7" fill="#102830"/>
      <rect x="59" y="30" width="80" height="11" rx="3" fill="#f9c472"/>
      <path d="M140 35H206" stroke="#93673c" stroke-width="2"/><text x="211" y="40">S/N</text>
      <text x="100" y="62" fill="white" font-size="11" text-anchor="middle">Батарея</text>`):''
  const label=graph('Пример отличия кода Model и серийного номера',
    `<rect x="15" y="8" width="270" height="88" rx="10" fill="white" stroke="#c1cecb"/>
      <rect x="25" y="19" width="250" height="26" rx="4" fill="#b9f7df"/>
      <text x="35" y="37">Model     ${e(q)}</text>
      <text x="35" y="70" fill="#6c7876">S/N      •••••••••••</text>`)
  return box('Маркировка и кабель',
    fold('Как читать этикетку',placement+label+'<p>Ищите поле Model на корпусе. На Mini 3 и Mini 3 Pro сверху в батарейном отсеке указан личный S/N. Для подбора он не нужен.</p>'+
      (name===mini4?'<p>В документах ЕС C0 встречается MT4MFVD, C1 — MT4MFVDB. Суффикс в коде требует отдельной проверки декларации своего аппарата.</p>':'')+
      linkDJI('Декларации DJI','https://www.dji.com/euro-compliance'))+
    (screen(rc)?'<p>У пульта экран встроен. Для вывода изображения телефон не нужен.</p>':
       fold('Как подключить телефон',graph('Схема соединения телефона с пультом',
       `<rect x="12" y="37" width="92" height="55" rx="10" fill="#15423f"/><rect x="196" y="15" width="90" height="75" rx="10" fill="#174153"/>
        <path d="M104 54 H196" stroke="#007361" stroke-width="4"/>
        <g text-anchor="middle" fill="white" font-size="12"><text x="58" y="62">${e(rc)}</text><text x="241" y="43">Телефон</text><text x="241" y="64">${e(S.port)}</text></g>
        <text x="150" y="45" font-size="12" text-anchor="middle">Данные</text>`)+
        (name.includes('Mini')?'<p>У RC-N1 и RC-N2 кабель связи с телефоном расположен у верхнего держателя. Нижний порт служит для зарядки. Для Micro-USB может потребоваться отдельный кабель.</p>':
        '<p>Подключите кабель передачи данных к большому USB-A на пульте. Сверьте разъём мобильного устройства.</p>'))))+
    box('Подобрать по аксессуару',
      pick('accessory','Уже есть',extraParts.map((x,i)=>[i,x[0]]),S.accessory||0)+
      item('Подтверждено в выборке',acc.slice(1).join(', '))+
      '<small>Для батареи Mini 3 на Mini 4 Pro уточните итоговую массу и ограничения в DJI Store. Блоки питания и региональные версии могут отличаться.</small>'+
      (name===mini3p?fold('Что добавляет Fly More Kit','<p>В дополнение к основному набору идут две штатные батареи, двусторонняя зарядная станция, кабель данных, сумка, запасные пропеллеры и винты. Сетевой адаптер 30 Вт приобретается отдельно.</p>'):'')+
      fold('Оценить вес при перевозке',
      groupUI(field('spares','Запасных батарей',spare,'number','min="0" max="24"'),field('massExtra','Прочие вещи, г',extra,'number','min="0" max="50000"'))+
      item('Аппарат в сборе',spec[name][4])+item('Корпус отдельно','Нет подтверждённых данных')+
      item('Одна запасная',fixed(weight.battery,1)+' г')+item('Оценка для сумки',(weight.under?'до ':'около ')+fixed(weight.total,1)+' г')+
      '<small>Стандартная батарея и пропеллеры уже учтены в массе аппарата. Пульт, сумка и зарядка неизвестны, введите их суммарный вес в прочие вещи. Не используйте расчёт для оценки взлётной массы.</small>',S.caseOpen))+
    box('Подойдёт ли замена',
      `<p>${e(name)} → ${e(other)}. Измените вторую модель выше.</p>`+
      checkUI('needScreen','Нужен вариант со встроенным экраном',S.needScreen)+
      checkUI('needFold','Только складные',S.needFold)+checkUI('need4k','Требуется 4K',S.need4k)+
      checkUI('needCold','Работа при −10 °C',S.needCold)+
      table(['Модель','Не подтверждено'],[name,other].map(x=>[x,meeting(x,S).join(', ')||'По выбранным критериям замечаний нет']))+
      item('Общие варианты',retained.join(', ')||'Неизвестны')+
      item('Проверить замену',replace.join(', ')||'—')+
      (replace.length?field('cost','Средняя цена замены одного, ₽',S.cost,'number','min="0" max="10000000"')+
       item('Если заменить весь список',estimate?nfmt(replace.length*estimate)+' ₽':'Введите свою цену'):''))
}
function productLink(slug,label) {
  return linkDJI(label,'https://www.dji.com/support/product/'+slug)
}
function specialistUI() {
  const cameraList=cameras.filter(x=>!S.shutter||x[5])
  const g=goggles.filter(x=>!S.glasses||x[0]===S.glasses)
  return box('Камеры и оборудование',
    fold('Оптика и механический затвор',
      checkUI('shutter','Только механический затвор',S.shutter)+
      table(['Аппарат','Камера','Формат','Область съёмки','Экв. мм','f/','Механический'],cameraList.map(([model,lens,size,mm,fn,m])=>{
        const row=SkySensors.rowsFor(model).find(r=>r.channel===lens||r.channel.startsWith(lens+' '))
        return [model,lens,size,row?SkySensors.size(row)+' · '+SkySensors.labels[row.kind]:'Нет данных',mm,fn,m?'Да':'Не отмечен']
      }))+
      '<small>Знаком ≈ отмечены расчёты по шагу пикселя. Источники и сравнение в одном масштабе доступны в разделе «Модели».</small>'+
      html(uniq(cameraList.map(x=>x[0])),name=>productLink(profile(name)[0][6],name)),S.shutterOpen)+
    fold('Подвесы и сменные камеры',
      table(['Носитель','Вариант','Камеры'],[
        ['Inspire 2','Сменные модули Zenmuse','X4S · X5S · X7'],
        ['Matrice 350 RTK','Сменные модули для обследования','H20 · H20T · H30 · H30T'],
        ['Matrice 350 RTK','Модуль для картографии','P1 · L1 · L2'],
        ['Mini 3 и 4 Pro','Встроенный подвес','Штатная камера']
      ])+'<p>Совместимость относится к одиночным модулям. Варианты установки нескольких подвесов и совместимости объективов уточняйте по инструкции DJI.</p>'+
      productLink('inspire-2','Inspire 2')+productLink('matrice-350-rtk','Matrice 350 RTK'))+
    fold('Очки и видеосистема',
      pick('glasses','Очки',[['','Все'],...uniq(goggles.map(x=>x[0]))],S.glasses)+
      table(['Очки','Аппарат','Связь'],g.map(x=>x.slice(0,3)))+
      '<small>Подборка из FAQ. Перед подключением уточните допустимый пульт и версии ПО.</small>'+
      html(uniq(g.map(x=>x[3])),slug=>productLink(slug,slug)),S.glassesOpen)+
    fold('Что означает IP55',
      '<p>Для Matrice 30 и Matrice 350 RTK DJI указывает IP55. Первая цифра 5 означает защиту от вредного проникновения пыли, вторая — от водяных струй в условиях испытания. Погружение не предусмотрено. Защита снижается при износе. Перед эксплуатацией проверьте заглушки и условия инструкции.</p>'+
      productLink('matrice-30','Matrice 30')+productLink('matrice-350-rtk','Matrice 350 RTK'))+
    fold('Редакции DJI Assistant 2',
      '<p>Для Mini 3, Mini 3 Pro и Mini 4 Pro смотрите список Consumer Drones. Для Phantom 4 Pro и Phantom 4 Pro V2.0 проверяйте редакцию Phantom. Наличие продукта в списке не гарантирует поддержку современной ОС.</p>'+
      linkDJI('Consumer Drones','https://www.dji.com/downloads/softwares/dji-assistant-2-consumer-drones-series')+
      linkDJI('Phantom','https://www.dji.com/downloads/softwares/assistant-dji-2-for-phantom'))+
    fold('Сравните два руководства',
      '<p>Внесите по одной строке «поле = значение». Используйте одинаковые единицы, например «масса = 249 г». Пустые строки и строки без знака равенства пропускаются.</p>'+
      groupUI(field('guideA','Редакция A',S.guideA),field('guideB','Редакция B',S.guideB))+
      textUI('propsA','Характеристики A',S.propsA)+textUI('propsB','Характеристики B',S.propsB)+
      action('manuals','Выделить различия')+
      (S.manualOpen?table(['Поле',S.guideA||'A',S.guideB||'B','Статус'],manualDiff(S.propsA||'',S.propsB||'')):''),S.manualOpen))
}
function kitsUI() {
  const m=models.find(x=>x.name===S.model)||models[0],s=spec[m.name],matches=searchModels(models,S.search.trim())
  const kit=saved('kits')
  const hint={'DJI GO':'Для этой модели в списке совместимости выбран клиент DJI GO. При проверке учитывайте точное название версии аппарата.',
    'DJI GO 4':'Эта модель указана в каталоге совместимости GO 4. Проверьте вариант аппарата перед установкой.',
    'DJI Fly':'Для этой модели в каталоге указан клиент Fly. Совместимость SDK проверяется отдельно.'}
  const list=Object.keys(spec)
  const options=matches.map(x=>[x.name,x.name+(spec[x.name]?' · '+spec[x.name][6]:'')])
  const current=matches.find(x=>x.name===m.name)?m.name:''
  const modelUI=box('Подбор по маркировке',
    `<p>Ищите по названию или коду Model на этикетке аппарата либо пульта. Не вводите серийный номер. Справочные коды есть для пяти моделей.</p>
     ${field('search','Код или модель · W322, RC231, Мавик',S.search,'search')}
     ${matches.length?pick('model','Совпадений · '+matches.length,[...current?[]:[['','Выберите аппарат']],...options],current):'<p>В локальном списке нет совпадений.</p>'}
     ${html(kit.filter(k=>!S.search||short(k.code).includes(short(S.search))),k=>action('restoreKit',k.code+' · '+k.title,k.code))}
     ${action('clearSearch','Сбросить поиск')}`)
  if(!current)return modelUI+specialistUI()
  const appBox=box(m.name,tag(m.app)+tag(m.sdk==='—'?'SDK неизвестен':'SDK '+m.sdk)+
    `<p>${e(hint[m.app]||m.note)}</p>${mobileURL[m.app]?linkDJI('Сверить список DJI','https://www.dji.com/downloads/djiapp/'+mobileURL[m.app]):''}
      ${btn('select','Выбрать в SkyShelf',models.indexOf(m),'text')}`)
  if(!s)return modelUI+appBox+specialistUI()+box('Подробные комплекты',`<p>Для этой модели нет локальной таблицы аксессуаров. Выберите комплект из изученной группы.</p>${html(list,x=>action('directKit',x,x))}`)
  const remotes=s[2].split(',')
  const rc=remotes.includes(S.remote)?S.remote:remotes[0]
  const mini=m.name.includes('Mini'),req=required(rc,S.port)
  const left=req.filter(x=>!S.parts.includes(x))
  const other=spec[S.kitB]?S.kitB:list.find(x=>x!==m.name)
  const dims=[S.ht,S.wd,S.thick].map(Number),gap=fit(dims)
  const source=mini?'https://www.dji.com/support/product/'+s[0]:modelPDF(m.name)
  return modelUI+appBox+box('Аппарат и пульт',`
    ${item('Коды для сверки',s[1])}
    ${table(['Вариант','Телефон','Ограничение'],remotes.map(r=>[r+(remoteCodes[r]?' · '+remoteCodes[r]:''),screen(r)?'Встроенный экран':'Нужен',screen(r)?'Проверьте прошивку':mini?'180 × 86 × 10 мм':'USB-A']))}
    <small>Справочная подборка по семейству, возможны региональные ревизии и другие пульты. Код лишь сужает поиск. Уточните совместимость региональной версии и требования в руководстве.</small>
    ${linkDJI('Спецификация DJI',source)}${linkDJI('Документы модели',modelPDF(m.name))}
    ${pick('remote','Пульт в комплекте',remotes,rc)}
    ${!screen(rc)?pick('port','Разъём телефона',['USB-C','Lightning','Micro-USB'],S.port):''}
    ${mini&&!screen(rc)?fold('Поместится ли телефон в чехле',`<div class="rs-three">${html(['ht','wd','thick'],(k,i)=>field(k,['Длина','Ширина','Толщина'][i]+', мм',S[k],'number','min="0.1" step="0.1"'))}</div>
      ${dims.every(x=>x>0&&x<1000)?tag('Запас '+gap.map(delta).join(' / ')+' мм',gap.some(d=>d<0)):tag('Введите три размера',true)}
      <small>Отрицательное значение указывает на превышение. Учтите выступ камеры и разъём.</small>`,S.dims):''}
    <h3>Проверьте наличие</h3>
    ${html(req,(x,i)=>checkUI('kit'+i,x,S.parts.includes(x)))}
    ${item('Ещё нужно',left.join(', ')||'Базовый комплект собран')}
    ${field('kitName','Название для себя',S.kitName)}
    <div class="actions">${action('saveKit','Сохранить комплект',rc,true)}${action('saveCard','Паспорт TXT',rc)}
    ${!mini?action('kitNotes','Выпуски этой модели',m.name):''}</div>`)+
    box('Сравнение комплектаций',pick('kitB','Вторая модель',list,other)+checkUI('skipSame','Только различия',S.skipSame)+
      table(['Показатель',m.name,other],titles.map((t,i)=>[t,kitRows(m.name)[i],kitRows(other)[i]]).filter(r=>!S.skipSame||r[1]!==r[2]))+
      '<small>Размеры Mini в сложенном виде без пропеллеров. Масса с обычной батареей. Отдельная масса корпуса неизвестна. Для Mini приведены примеры карт из списка DJI.</small>'+linkDJI('Документы второй модели',modelPDF(other)))+
    caseUI(m.name,other,rc)+specialistUI()+
    (kit.length?box('Мои наборы',html(kit,k=>fold(k.code+' · '+k.title,`<pre>${e(kitText(k))}</pre>${action('saveLabel','Карточка для кейса',k.code)}${action('printKit','Напечатать',k.code)}${action('forgetKit','Удалить',k.code)}`))):'')
}

// Self-contained teaching fixtures. Numbers in controls are bounded before calculation.
const toolsLab=['Угол','Оптика','Датчик','Порог','Карта','RAW']
const defs={
  'Угол':[['Градусы',350,-720,720,1],['Отсчёт',8191,0,8191,1]],
  'Оптика':[['ID',4,0,255,1],['Старший байт',1,0,255,1],['Младший байт',26,0,255,1],['Сенсор A, мм',6.2,1,36,0.1],['Сенсор B, мм',12,1,36,0.1],['Искажение',0.1,-0.5,0.5,0.01]],
  'Датчик':[['Смещение X',-14,-100,100,1],['Шум',25,0,100,1],['Выброс X',6000,0,30000,1],['Опора X',0,-100,100,1],['Опора Y',0,-100,100,1],['Опора Z',0,-100,100,1]],
  'Порог':[['Отсчёт',2.3456,0,65.535,0.0001],['Качество',40,0,255,1],['Порог',40,-128,127,1]],
  'Карта':[['Ошибок подряд',2,0,20,1],['Код формата',7,0,255,1]],
  RAW:[['CFA',5,5,8,1],['Чёрный',0,0,5000,1],['Белый',16383,5001,65535,1],['Шаг EV',1,0,4,0.25],
    ['Уровень, %',25,0,100,1],['Ширина сетки',3,2,6,1],['Сумма весов',0.1,0,1,0.01],['Сдвиг, пикс.',8,0,18,1]]
}
const fixed=(v,k=2)=>Number(v.toFixed(k)).toLocaleString('ru-RU',{maximumFractionDigits:k})
const points=(data,x,y)=>data.map((v,i)=>[fixedSvg(x(v,i)),fixedSvg(y(v,i))].join(',')).join(' ')
const fixedSvg=n=>Number(n.toFixed(3))
const graph=(desc,content,h=105)=>`<svg class="rs-plot" viewBox="0 0 300 ${h}" role="img" aria-label="${e(desc)}">${content}</svg>`
const path=(coords,color='#006857',width=2)=>`<polyline points="${coords}" stroke="${color}" stroke-width="${width}" fill="none"/>`
const range=n=>Array.from({length:n},(_,i)=>i)
function labResult(name,v,opt={}) {
  if(name==='Угол') {
    const [angle,sample]=v
    return [wrap(angle),encoder(sample)]
  }
  if(name==='Карта')return simulateCard(!opt.noCard,Array(v[0]).fill(1).concat(0),v[1])
  if(name==='Порог')return sound(...v)
  if(name==='Датчик')return spread(opt.empty?[]:readings(...v),v.slice(3))
  if(name==='Оптика')return lens(...v)
  return raw(opt.saturated?rawSample.map(()=>[0,0,65535,65535]):rawSample,[0,v[3],v[3]*2],v[0],v[1],v[2])
}
function exposureUI(step,shift) {
  const rows=exposurePlot(step,shift)
  return fold('Шаг экспозиции и движение',
    '<p>Условная сцена RGB, яркость по коэффициентам Rec.709. Чем больше шаг EV, тем раньше насыщаются отдельные каналы.</p>'+
    table(['EV','Яркость','R','G','B'],rows.map(x=>[x.ev,x.brightness,...x.rgb]))+
    graph('Яркость и три канала',html(['#283e4c','#ca3b45','#008360','#1759d9'],(color,k)=>
      path(points(rows,(_,i)=>30+i*120,r=>100-(k?r.rgb[k-1]:r.brightness)*0.35),color)))+
    graph('Три положения движущейся мишени и их наложение',
      html(rows,({start},i)=>`<rect x="${start*4}" y="${i*23}" width="60" height="18" rx="2" fill="#109471"/>
        <rect x="${start*4}" y="78" width="60" height="18" fill="#15423f" opacity="0.42"/>`))+
    '<small>Последняя строка складывает три силуэта без совмещения. Сдвиг задаётся отдельно от расчёта RAW. При нулевом сдвиге контуры совпадают.</small>',true)
}
function rawHistogram(data,lo,hi) {
  const h=histogram(data,lo,hi)
  const peak=Math.max(1,...h.bins)
  return graph('Гистограмма RAW от 0 до 65535. Чёрная и оранжевая линии показывают пороги',
    html(h.bins,(n,i)=>`<rect x="${2+i*18.5}" y="${98-90*n/peak}" width="16" height="${90*n/peak}" fill="#76c9b9"/>`)+
    html([lo,hi],(x,i)=>`<path d="M${2+x/65535*296} 0v100" stroke="${i?'#d65b21':'#153d36'}" stroke-width="2"/>`))+
    item('До чёрного / от белого',h.dark+' / '+h.bright)
}
async function jpegLesson() {
  const plot=$('rsJpeg')
  const ctx=plot.getContext('2d',{willReadFrequently:true})
  const original=ctx.createImageData(256,32)
  for(let i=0;i<256*32;i++) {
    const x=i%256
    original.data.set([x,x,x,255],i*4)
  }
  ctx.putImageData(original,0,0)
  const file=await new Promise(resolve=>plot.toBlob(resolve,'image/jpeg',0.35))
  if(!file||file.type!=='image/jpeg'||!plot.isConnected)throw Error('JPEG недоступен')
  const bitmap=await createImageBitmap(file)
  ctx.drawImage(bitmap,0,32)
  bitmap.close()
  const sample=ctx.getImageData(0,32,256,32)
  const errors=[]
  for(let i=0;i<256*32;i++) {
    const error=Math.abs(sample.data[4*i]-i%256)
    errors.push(error)
    sample.data.set([Math.min(255,error*50),35,64,255],i*4)
  }
  ctx.putImageData(sample,0,64)
  $('rsLoss').textContent='Максимальная ошибка '+Math.max(...errors)+' из 255, изменено пикселей '+errors.filter(Boolean).length+' из '+errors.length
}
function drawLab(name,v,res) {
  if(name==='Угол') {
    const [angle,sample]=v,theta=angle*Math.PI/180
    const line=path('75,75 '+(75+60*Math.sin(theta))+','+(75-60*Math.cos(theta)),'#00594b',3)
    return graph('Круг и переход через 180 градусов',
      `<circle cx="75" cy="75" r="60" stroke="#7bbfb4" fill="white" stroke-width="3"/>${line}
      <text x="73" y="97" text-anchor="middle">${res[0]}°</text>`+
      path(points(range(101),i=>160+1.3*i,i=>135-i*1.2),'#c55922')+
      path(points(range(101),i=>160+1.3*i,i=>75-wrap(i*3.6)/3)),150)+
      item('Оранжевый · исходный угол',angle+'°')+item('Зелёный · нормализованный',res[0]+'°')+
      item('±π при нормализации','+180° → +180° · −180° → −180°')+
      item('Отсчёт ÷ 8191',fixed(sample/8191,5)+' оборота')+item('Угол шкалы',fixed(res[1],5)+' рад')+
      '<small>Учебный круг показывает равенство направлений 350° и −10°. Пределы механизма и ось датчика не определены.</small>'
  }
  if(name==='Карта')return checkUI('noCard','Извлечь карту в примере',S.noCard)+
    item('Попыток',res.attempts)+item('Ответ',res.status)+
    `<div class="rs-tries">${html(range(res.attempts),i=>tag(i+1,i<v[0]))}</div>
      <p>После ошибок подаём код успеха 0. Проверка останавливается на 20-й неудаче. Значения 7, 11 и 12 приняты в изученной ветви. Названия файловых систем неизвестны.</p>`
  if(name==='Порог')return table(['Шаг','Результат'],[
    ['float32 × 1000',fixed(res.scaled,5)],['Усечение',res.word],['Строго больше',v[1]+' > '+v[2]+' · '+(v[1]>v[2]?'да':'нет')],
    ['Выход 1',res.pair[0]],['Выход 2',res.pair[1]]])+'<p>При равенстве и ниже порога передаются служебные 65535 и 0. Физические единицы не установлены.</p>'
  if(name==='Оптика') {
    const [id,hi,lo,wa,wb,k]=v
    const grid=range(9).map(i=>i/4-1)
    const deform=(x,y)=>1+k*(x*x+y*y)
    const curves=grid.flatMap(x=>[false,true].map(flip=>path(points(grid,
      y=>150+40*(flip?x:y)*deform(x,y),y=>85+40*(flip?y:x)*deform(x,y)),'#006857',1)))
    return item('ID '+id,res.name)+item('EFL · ('+hi+' × 256 + '+lo+') / 100',fixed(res.value/100)+' мм')+
      item('Внутренний коэффициент',fixed(res.coefficient))+
      (res.warning?tag('EFL отличается от ожидаемого',true):'')+
      '<p>Проверьте Chicony с ID 2 и байтами 0 и 124. Интерпретация коэффициента как фокусного расстояния не подтверждена.</p>'+
      item('Расчётный угол A / B',res.value?[wa,wb].map(w=>fixed(fov(w,res.value/100),1)+'°').join(' / '):'EFL равен нулю')+
      graph('Пример радиальной дисторсии',curves.join(''),170)+item('Сдвиг по X в углу',fixed(k*80)+' пикс.')+
      '<small>Сетка и оптический угол — отдельные учебные модели. Коэффициент искажения выбран вручную.</small>'
  }
  if(name==='Датчик') {
    const empty=checkUI('empty','Пустое окно измерений',S.empty)
    if(!res)return empty+graph('Пропуск измерения',path('0,50 90,50 100,60')+path('200,40 210,50 300,50'))+tag('Измерение пропущено',true)
    const rows=readings(...v),hi=Math.max(...rows.map(x=>Math.abs(x[0])),100)
    return empty+graph('Ось X, среднее и входные данные',path(points(rows,(_,i)=>2*i,row=>52-50*row[0]/hi))+
      path('0,'+(52-50*res.avg[0]/hi)+' 300,'+(52-50*res.avg[0]/hi),'#db631f'))+
      item('Среднее X без выброса',fixed(res.avg[0]-v[2]/150))+
      table(['Ось','Среднее','Медиана','К нулю','Вниз','С опорой'],['X','Y','Z'].map((x,i)=>[x,fixed(res.avg[i]),res.median[i],res.center[i],Math.floor(res.avg[i]),fixed(res.corrected[i],4)]))+
      html(res.totals,(t,i)=>`<div class="rs-item">${'XYZ'[i]} · ${nfmt(t)}<meter min="0" max="${Math.max(1,sum(res.totals))}" value="${t}"></meter></div>`)+
      item('Разброс · целые / float32',res.integer+' / '+res.float)+
      item('Первое расхождение сумм',res.first?'Шаг '+res.first.at+' · '+res.first.intSum+' / '+res.first.floatSum:'Нет')+
      fold('Все 150 троек',table(['№','X','Y','Z'],rows.map((r,i)=>[i+1,...r])))+
      '<small>Столбцы показывают вклад в сумму квадратов. Опора вычитается из среднего каждой оси до деления на 65,5.</small>'
  }
  const [cfa,lo,hi,step,percent,width,total]=v
  const q=percent/100,grid=range(3).map(y=>range(width).map(x=>weight((y*width+x)/(width*3-1))))
  const map=rows=>`<div class="rs-grid" style="grid-template-columns:repeat(${width},1fr)">${html(rows.flat(),x=>`<span style="background:rgba(6,164,130,${x*0.45})">${fixed(x,2)}</span>`)}</div>`
  const frames=S.saturated?rawSample.map(()=>[0,0,65535,65535]):rawSample
  const shots=frames.flat()
  return checkUI('saturated','Кадры с насыщением',S.saturated)+
    graph('Вес от яркости',path(points(range(101),i=>3*i,i=>100-95*weight(i/100)))+
      `<circle cx="${q*300}" cy="${100-95*weight(q)}" r="5" fill="#c55922"/>`)+
    `<label>Проведите по шкале яркости<input type="range" min="0" max="100" value="${percent}" data-rfield="brightness"></label><output id="rsWeight">${percent}% · вес ${fixed(weight(q),6)}</output>`+
    rawHistogram(shots,lo,hi)+
    `<p>CFA ${cfa}. Для веса берём выделенную диагональ. Сохраняем положения остальных отсчётов.</p>
     <div class="rs-mosaics">${html([...frames,res.pixels],(r,i)=>`<div><b>${i===3?'Итог':fixed(i*step)+' EV'}</b><div class="rs-grid">${html(r,(x,k)=>`<span class="${i!==3&&res.pair.includes(k)?'rs-key':''}">${x}</span>`)}</div></div>`)}</div>`+
    table(['Кадр','Среднее','После отсечки','Вес','Доля','Вклад в ①'],res.avgs.map((x,i)=>[i+1,x,res.inputs[i],fixed(res.base[i],4),fixed(res.weights[i],4),fixed(res.contributions[i][0],5)]))+
    item('Итог на 1 / 65 534',res.pixels.filter(x=>x===1).length+' / '+res.pixels.filter(x=>x===65534).length)+
    '<p>Среднее округляется вниз. Для веса второго кадра потолок 12 000, для третьего минимум 5200. Сами отсчёты не обрезаются на этом шаге.</p>'+
    item('Отдельный тест суммы '+fixed(total),blend([total,0,0],[1,0,2]).fallback?'Резервный кадр 2':'Нормировка весов')+
    exposureUI(step,v[7])+
    fold('Видимые потери JPEG',`<p>8-битная шкала серого, JPEG при качестве 0,35 и карта ошибок. Чем краснее пиксель внизу, тем сильнее отклонение. Результат зависит от кодека браузера.</p>
      ${action('jpeg','Сравнить градиенты')}<canvas id="rsJpeg" width="256" height="96" aria-label="Оригинал, JPEG, отклонение"></canvas><output id="rsLoss" aria-live="polite"></output>`)+
    fold('Сглаживание 3 × 3 · отдельная сетка',map(grid)+map(smooth(grid))+
      item('Окно в левом верхнем углу',neighbourhood(grid,0,0).map(x=>fixed(x)).join(' · '))+
      item('Фильтр',width===2?'Пропуск для узкой сетки':'Среднее с повторением краёв'),true)
}
function labUI() {
  const v=S.testLab[S.tool]||defs[S.tool].map(d=>d[1])
  const test=saved('experiments')
  return box('Песочница · Advanced 1.11.20',
    `<p>Искусственные входы. Отдельные расчёты без подключения к аппарату. Названия функций выбраны авторами исследования.</p>
    ${pick('tool','Опыт',toolsLab,S.tool)}
    <div class="rs-three">${html(defs[S.tool],([label,init,min,max,step],i)=>field('param'+i,label,v[i],'number',`min="${min}" max="${max}" step="${step}"`))}</div>
    <div class="actions">${action('runLab','Пересчитать','',true)}${action('defaultLab','Сбросить')}${action('saveLab','Запомнить')}</div>
    ${drawLab(S.tool,v,labResult(S.tool,v,S))}
    <small>Значения округлены для чтения. Модель RAW использует двойную точность, возможна разница в единицу при округлении.</small>`)+
    (test.length?box('Сохранённые опыты · до 30',html(test,(t,i)=>
      action('loadLab',t.tool+' · '+t.v.join(' / '),i))+action('clearLabs','Очистить опыты')):'')
}

const claimTypes=['Факт','Гипотеза','Пробел','Противоречие']
const sourceTypes=['Документ DJI','Данные сообщества','Свой замер']
const apiPages='https://developer.dji.com/api-reference/android-api/'
const sdkHelp=[
  ['Модель','getModel()','BaseClasses/DJIBaseProduct.html','Без установленной связи модель может быть неизвестна'],
  ['Узел камеры','getCamera()','Components/Camera/DJICamera.html','Проверьте конкретный модуль. Возможны несколько камер'],
  ['Подвес','getGimbal()','Components/Gimbal/DJIGimbal.html','Потребуется установленный подвес и поддержка конкретной функции'],
  ['Версия комплекта','getFirmwarePackageVersion()','BaseClasses/DJIBaseProduct.html','Номер общего пакета может отличаться от версии компонента']
]
function descendants(notes,id) {
  const ids=new Set([id])
  for(let i=0;i<notes.length;i++) {
    const n=ids.size
    for(const x of notes)if(ids.has(x.parentID))ids.add(x.id)
    if(n===ids.size)break
  }
  return notes.filter(x=>x.id!==id&&ids.has(x.id))
}
function traceEvidence(notes,x) {
  const seen=new Set(),chain=[]
  while(x) {
    if(seen.has(x.id))throw Error('Циклическая ссылка в источниках')
    seen.add(x.id)
    chain.push(x)
    x=notes.find(y=>y.id===x.parentID)
  }
  return chain
}
const rights=['Нет изображений','Права проверены','Уточнить лицензию']
const claimFields=['rights','claim','citation','edition','reference','challenge','decision','review','accessed','checked','sourceKind','judgment','parentID','id']
function printableLedger(log) {
  return log.map(x=>[x.medium||'—',x.local,x.date,x.hash,x.bin?.hash||'—',x.rev].join('\n'))
}
function archiveRows(list) {
  return list.map(x=>Object.fromEntries(claimFields.map(k=>[k,k==='rights'?(x[k]||rights[0]):String(x[k]||'')])))
}
function cleanPrint() {
  $('rsPaper')?.remove()
  document.body.classList.remove('rs-print')
}
function printPaper(subject,paragraphs) {
  if(!paragraphs.length)return toast('Нет записей для печати')
  cleanPrint()
  const paper=document.createElement('div')
  paper.id='rsPaper'
  paper.innerHTML=`<h1>SkyShelf · ${e(subject)}</h1><p>${stamp()} · ${e(rev)}</p>
    ${html(paragraphs,(row,i)=>`<section><b>№ ${i+1}</b><p>${e(row)}</p></section>`)}`
  document.body.appendChild(paper)
  document.body.classList.add('rs-print')
  if(typeof Sky.printSheet==='function')Sky.printSheet()
  else window.print()
}
window.addEventListener('afterprint',cleanPrint)
new MutationObserver(()=>{if(root.hidden)cleanPrint()}).observe(root,{attributeFilter:['hidden']})
function importClaims(data) {
  const validDate=d=>/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))
  if(data?.format!=='SkyShelf-Research-1'||!Array.isArray(data.notes)||data.notes.length>60)throw Error('Нужен экспорт заметок SkyShelf v1')
  const notes=data.notes.map(x=>{
    if(x&&typeof x==='object'&&x.rights==null)x.rights=rights[0]
    if(!x||!rights.includes(x.rights)||claimFields.some(k=>typeof x[k]!=='string'||x[k].length>2000)||
      !x.claim.trim()||!x.id||!validDate(x.accessed)||!validDate(x.checked)||
      !claimTypes.includes(x.judgment)||!sourceTypes.includes(x.sourceKind))throw Error('В заметке отсутствуют обязательные поля')
    return Object.fromEntries(claimFields.map(k=>[k,x[k]]))
  })
  const merged=new Map(saved('notes').map(x=>[x.id,x]))
  for(const x of notes) {
    if(merged.has(x.id)&&claimFields.some(k=>x[k]!==merged.get(x.id)[k]))throw Error('Конфликт редакций. Сохраните заметки по отдельности')
    merged.set(x.id,x)
  }
  const all=[...merged.values()]
  if(all.length>60||all.some(x=>x.parentID&&!merged.has(x.parentID)))throw Error('Больше 60 заметок или отсутствует исходное наблюдение')
  for(const x of all)traceEvidence(all,x)
  if(remember('notes',all))toast('Заметок в архиве · '+all.length)
}
const cite=n=>[n.sourceKind,n.citation,n.edition,n.reference,'дата обращения '+n.accessed].filter(Boolean).join(' · ')
function saveNote() {
  if(!S.claim?.trim()||!S.citation?.trim()){toast('Нужны утверждение и источник');return}
  const fields=Object.fromEntries(claimFields.map(k=>[k,String(S[k]||'').trim()]))
  Object.assign(fields,{rights:S.rights||rights[0],checked:stamp(),accessed:S.accessed||stamp(),judgment:S.judgment||claimTypes[0],
    sourceKind:S.sourceKind||sourceTypes[0],id:Date.now().toString(36)})
  const notes=saved('notes')
  if(notes.length>=60){toast('Лимит 60 заметок. Экспортируйте архив');return}
  const next=[fields,...notes]
  if(new Blob([JSON.stringify({format:'SkyShelf-Research-1',notes:next})]).size>maxText) {
    toast('Архив достиг 128 КиБ. Сократите запись или сохраните архив перед очисткой')
    return
  }
  if(remember('notes',next)) {
    for(const k of claimFields)S[k]=''
    toast('Заметка сохранена')
  }
}
function claimsUI() {
  const notes=saved('notes')
  const expired=x=>Date.now()-Date.parse(x.checked)>180*86400000||
    notes.some(n=>n.parentID&&n.decision&&n.id>x.id&&traceEvidence(notes,x).some(a=>a.id===n.parentID))
  const show=notes.filter(x=>!S.reviewDue||expired(x))
  return box('Мои доказательства',
    `<p>Запишите наблюдение и источник. Спорный вывод можно уточнить новой записью со ссылкой на предыдущую.</p>
    ${field('claim','Тезис',S.claim)}${groupUI(pick('judgment','Оценка',claimTypes,S.judgment),pick('sourceKind','Происхождение',sourceTypes,S.sourceKind))}
    ${field('citation','Источник или название документа',S.citation)}
    ${groupUI(field('edition','Редакция и страница',S.edition),field('accessed','Дата обращения',S.accessed||stamp(),'date'))}
    ${field('reference','Адрес или номер примера',S.reference)}
    ${pick('parentID','Предыдущее наблюдение',[['','Новая тема'],...notes.map(x=>[x.id,x.claim])],S.parentID)}
    ${field('challenge','Что может опровергнуть тезис',S.challenge)}
    ${field('decision','Решение и причина правки',S.decision)}
    ${field('review','Довод рецензента',S.review)}
    ${pick('rights','Права на схемы в источнике',rights,S.rights)}
    ${notes.some(x=>x.rights===rights[2])?tag('В архиве есть схемы с неясными правами. Экспортируем только текст.',true):''}
    ${action('storeNote','Сохранить наблюдение','',true)}${action('shareNotes','Экспорт заметок')}
    ${fileUI('knowledge','Импорт архива заметок v1')}
    <small>Экспортируется только текст заметок. Проверьте поля на личные данные перед передачей. Лимит импорта 128 КиБ.</small>
    ${notes.length?field('thematic','Тема подборки для печати, пусто для всех',S.thematic)+action('printNotes','Печать или PDF'):''}
    ${checkUI('reviewDue','Пересмотр · старше 180 дней или изменилось основание',S.reviewDue)}
    ${html(show,x=>fold(x.judgment+' · '+x.claim,
      item('Проверено',x.checked)+item('Схемы',x.rights||rights[0])+`<p>${e(cite(x))}</p>`+
      fold('Цепочка доказательств',html(traceEvidence(notes,x),n=>item(n.claim,cite(n)))+
        item('Зависимые тезисы',descendants(notes,x.id).map(n=>n.claim).join(' · ')||'—'))+
      (x.challenge?item('Опровержение',x.challenge):'')+(x.decision?item('Решение',x.decision):'')+
      (x.review?item('Рецензия',x.review):'')+action('citation','Источник TXT',x.id)+action('follow','Уточнить',x.id)))}
    ${notes.length?action('eraseNotes','Удалить все заметки'):''}`)
}
function mobileUI() {
  return fold('Как SkyShelf получает данные SDK',
    table(['Что читаем','MSDK 4.18','MSDK 5.21.0'],apiCompare)+
    '<p>В обеих ветках реализовано чтение состояния камеры и углов подвеса. SDK 4 использует методы и обратные вызовы. SDK 5 отслеживает значения ключей. Для недоступного компонента данных нет. Поддержка модели не подтверждает наличие каждой функции.</p>'+
    item('Пример SDK 4','Mobile-SDK-Android · getCamera() → setSystemStateCallback')+
    item('Пример SDK 5','Mobile-SDK-Android-V5 · CameraKey.KeyIsRecording → слушатель')+
    linkDJI('Камера SDK 4',apiPages+'Components/Camera/DJICamera.html')+
    linkDJI('Подвес SDK 4',apiPages+'Components/Gimbal/DJIGimbal.html')+
    linkDJI('Руководство SDK 5','https://developer.dji.com/doc/mobile-sdk-tutorial/en/'))+
    fold('Изменения интерфейса API',
      '<p>Вставьте публичные сигнатуры по одной на строку. Сохраните префикс @Deprecated на той же строке. Сверяются только указанные записи.</p>'+
      textUI('apiOld','Прежний список',S.apiOld)+textUI('apiNew','Новый список',S.apiNew)+action('apiChanges','Сравнить интерфейсы')+
      (S.apiOpen?table(['Сигнатура','Изменение'],apiDiff(S.apiOld||'',S.apiNew||'')):''),S.apiOpen)+
    fold('Приложения и руководство к модели',
      '<p>Функции зависят от модели и выпуска. Для каждого примера откройте руководство в документах серии.</p>'+
      html([
        ['DJI GO','Phantom 3 Advanced','С версии 1.4.10 добавлена запись 2,7K','phantom-3-adv'],
        ['DJI GO 4','Phantom 4 Pro','Для фотографий доступен механический затвор до 1/2000 с','phantom-4-pro'],
        ['DJI Fly','Mini 3','JPEG и DNG. Поддержка размера снимка зависит от режима и версии','mini-3']
      ],([app,name,condition,slug])=>`<div class="rs-part">${e(app)} · ${e(name)}<p>${e(condition)}</p>${linkDJI('Руководство серии','https://www.dji.com/downloads/products/'+slug)}</div>`))+
    fold('Компоненты из APK',
      '<p>В разметке GO 3.1.83 есть AndroidX, в GO 3.1.8 — виджет RecyclerView предыдущей библиотеки. В выборке из 19 сборок наблюдался класс Gradient библиотеки AMap. По названию класса лицензию конкретной поставки определить нельзя.</p>'+
      table(['Компонент','Условия и источник'],[
        ['AndroidX RecyclerView','Android Open Source Project · Apache 2.0 · androidx/recyclerview'],
        ['AMap Gradient','Права и редакцию лицензии сверяйте с уведомлениями поставщика']
      ])+'<code>https://android.googlesource.com/platform/frameworks/support/+/androidx-main/recyclerview/recyclerview/src/main/java/androidx/recyclerview/widget/RecyclerView.java</code>')
}
function sourcesUI() {
  const data=db.checks||[]
  return fold('Доступность документов DJI · '+data.length,
    '<small>HTTP 200 подтверждает ответ при последней проверке. Автоматический выбор регионального сайта тоже меняет адрес. Проверьте язык и редакцию документа.</small>'+
    html(data,x=>fold(x.name+' · '+x.date+' · '+(x.status||'нет ответа'),
      `<code>${e(x.url)}</code>${x.verified?linkDJI('Открыть проверенный адрес',x.verified):tag('Нет подтверждения',true)}
      ${x.verified&&x.verified!==x.url?`<code>${e(x.verified)}</code>`:''}`)))
}
function archiveUI() {
  const apps=db.apps,opts=apps.map((x,i)=>[i,x.app+' · '+x.version+' ('+x.code+')'])
  const a=apps[S.appA],b=apps[S.appB],d=compareApps(a,b)
  const termsView=terms.filter(r=>short(r.join(' ')).includes(short(S.gloss)))
  return box('Как читать исследование',
    `<p>${tag('Факт')} В A-1.11.20 есть 16 записей и 13 уникальных значений SHA-256.</p>
      <p>${tag('Гипотеза',true)} Назначения модулей сопоставлены со справочником сообщества o-gs. Привязка к конкретной плате требует её маркировки.</p>
      ${fold('Открытые вопросы',table(['Область','Что неизвестно','Что нужно'],[
       ['FPGA 1900','Плата конкретного экземпляра','Маркировка OFDM или ведомость комплекта'],
       ['Угол 0400','Ось механизма','Документация датчика подвеса'],
       ['Оптика 1700','Назначение коэффициента','Сопоставимая спецификация объектива'],
       ['Дальномер 1701','Единицы результата','Известные испытательные значения'],
       ['RAW 0100','Выравнивание движущейся сцены','Сравнение серий исходных DNG'],
       ['Карта 0101','Значение кода формата','Документированная таблица кодов'],
       ['APK','Фактические запросы разрешений','Наблюдение штатного клиента на телефоне']
      ]))}
      ${fold('Материалы для повторной проверки',item('Каталог',rev)+
       item('Численные проверки','Node 22.15+, JDK 17+. Проверено на Node 24.22.3 и JDK 21')+
       item('Учебная компиляция','GCC 14.2.0 · Debian x86-64 · -O2')+
       '<p>Углы, RAW и порог проверяются на искусственных данных без файла DJI. Ниже — отсутствующие локальные сверки по образцам. Отмечены только совпадения из вашего журнала с текущей базой.</p>'+
       table(['Пакет','Нужен ZIP','Нужен BIN'],pkgs.map(p=>{
         const rows=saved('log').filter(x=>x.rev===rev)
         const zip=rows.some(x=>x.hash===p.zip),bin=rows.some(x=>x.hash===p.bin||x.bin?.hash===p.bin)
         return [p.key,zip?'Сверен':'Нужен',bin?'Сверен':'Нужен']
       })))}
      <p>${tag('Пробел',true)} По одной таблице нельзя установить, какая функция устранила ошибку ESC.</p>
      ${action('showPkg','1 · Состав A-1.11.20','A-1.11.20')}${action('walk','2 · Узел 0400')}${action('demo','3 · Проверить формулу','Угол')}
      ${fold('Что осталось после компиляции',`<p>В учебном примере для unsigned int выражения <code>n + n</code> и <code>2 * n</code> после GCC 14.2 x86-64 с -O2 дали одну последовательность <code>8d 04 3f c3</code> до выравнивания. По ней невозможно выбрать исходное выражение.</p>
      <p>BIN хранит данные и инструкции модуля. APK включает ресурсы и скомпилированный код. Образ FPGA не восстанавливает проект HDL и настройки сборки.</p>`)}
      ${fold('Реконструкции на синтетических данных',html(toolsLab,t=>action('demo',t,t))+'<small>Имена вычислений придуманы для SkyShelf. Образцы на основе наблюдений A-1.11.20. Результаты не определяют пригодность к полёту.</small>')}`)+
    box('Код и лицензии',sourcesUI()+mobileUI()+
      `${fold('Функции Android SDK 4',`<p>Справка для чтения данных. Зависит от модели, прошивки и регистрации. В SDK 5 набор интерфейсов другой.</p>
       ${html(sdkHelp,([label,method,path,limit])=>`<div class="rs-part">${linkDJI(label,apiPages+path)}<code>${e(method)}</code><p>${e(limit)}</p></div>`)}
       ${linkDJI('Версии SDK 5','https://developer.dji.com/doc/mobile-sdk-tutorial/en/')}`)}
       <p>Публичность репозитория сама по себе не даёт разрешения на любое использование. Проверяйте редакцию лицензии для выбранного коммита.</p>${html(components,([name,file,about,rights])=>fold(name,
        `<p>${e(about)} · ${e(rights||'Условия DJI EULA, проверить ограничения SDK перед распространением')}</p>
         <small>GitHub · на дату сверки проект не архивирован. Последняя отправка кода ${e(reposUpdated[name])}.</small>
         <code>https://github.com/dji-sdk/${e(name)}/blob/${e(file)}</code>${rights?'':linkDJI('DJI EULA','https://developer.dji.com/policies/eula/')}`))}`)+
    box('Разрешения Android · 19 APK',
      `${fold('Откуда известны функции интерфейса',
      `<p>${tag('Только интерфейс',true)} В Fly 1.21.22 файлы gallery_segment_edit_slow_motion_panel.xml и editor_export_watermark_layout.xml указывают на элементы замедления и водяного знака. Поведение редактора не проверено.</p>
      <p>${tag('Статическое наблюдение')} В GO 3.1.8 доступно описание шкалы редактора. В GO 3.1.83 в разметке используется AndroidX. Замену видеокодека по этому изменению установить нельзя.</p>
      <p>Версия, зависимости и инструмент исследования · Android SDK Build Tools 35.0.0, aapt dump badging и apksigner. Установка APK не выполнялась.</p>`)}
      ${html(uniq(apps.map(x=>x.app)),app=>`<div class="rs-item">${e(app)} · ${apps.filter(x=>x.app===app).length}<meter min="0" max="19" value="${apps.filter(x=>x.app===app).length}"></meter></div>`)}
      <p>17 сборок GO, по одной GO 4 и Fly. Всего 16 номеров GO. Изучена выборка, полная история неизвестна.</p>
      ${groupUI(pick('appA','Раньше',opts,S.appA),pick('appB','Позже',opts,S.appB))}
      ${a.app===b.app&&a.version===b.version&&a.code!==b.code?tag('Одна версия, разные номера сборок',true):''}${a.app!==b.app?tag('Сравнение разных приложений',true):''}
      ${html([a,b],x=>fold(x.app+' '+x.version+' · '+x.source,`<small>${x.source==='DJI'?'Официальная ссылка':'Исторический экземпляр, сторонний архив'} · SDK min ${e(x.min_sdk)}, target ${e(x.target_sdk)}</small><code>${x.sha256}</code>`))}
      ${cards([['Добавлено',d.added.length],['Убрано',d.removed.length],['Общие',d.common.length]])}
      ${fold('Все заявления манифеста',table(['Разрешение','Статус','Использование'],[...d.added,...d.removed,...d.common].map(i=>
        [db.permissions[i],d.added.includes(i)?'Добавлено':d.removed.includes(i)?'Убрано':'Оба','Не проверялось'])))}
      <small>Метаданные aapt из Android SDK Build Tools 35.0.0. Факт выдачи доступа и работу функций по ним установить нельзя.</small>`)+
    box('Словарь',field('gloss','Сокращение или термин',S.gloss,'search')+table(['Код','Оригинал','Перевод'],termsView))+claimsUI()
}

function changeSeries(series) {
  S.series=series
  S.checkedPkg=''
  S.query=S.topic=S.year=''
  S.older='1.10.90'
  S.newer='1.11.20'
}
function directKit(name) {
  S.model=name
  S.parts=[]
  S.remote=''
  S.kitName=''
  S.port='USB-C'
}
function stateField(el) {
  const k=el.dataset.rfield
  if(!k)return
  if(k==='brightness') {
    const v=S.testLab.RAW||defs.RAW.map(d=>d[1])
    v[4]=Number(el.value)
    S.testLab.RAW=v
    root.querySelector('[data-rfield="param4"]').value=v[4]
    $('rsWeight').textContent=v[4]+'% · вес '+fixed(weight(v[4]/100),6)
    const dot=root.querySelector('.rs-plot circle')
    if(dot){dot.setAttribute('cx',v[4]*3);dot.setAttribute('cy',100-95*weight(v[4]/100))}
    return
  }
  const v=el.type==='checkbox'?el.checked:el.value
  if(k.startsWith('param')) {
    const i=Number(k.slice(5))
    const values=S.testLab[S.tool]||defs[S.tool].map(d=>d[1])
    const [,init,min,max,step]=defs[S.tool][i]
    values[i]=between(v===''?init:step===1?Math.round(Number(v)):Number(v),min,max)
    S.testLab[S.tool]=values
  } else if(/^kit\d+$/.test(k)) {
    const rc=S.remote||spec[S.model][2].split(',')[0]
    const piece=required(rc,S.port)[Number(k.slice(3))]
    S.parts=v?uniq([...S.parts,piece]):S.parts.filter(x=>x!==piece)
  } else if(k==='series')changeSeries(v)
  else if(k==='model') {if(v)directKit(v)}
  else {
    if(k==='remote'||k==='port')S.parts=S.parts.filter(x=>['Аппарат','Батарея','Зарядное устройство','Пропеллеры','microSD'].includes(x))
    if(['ht','wd','thick'].includes(k))S.dims=true
    if(k==='watch')S.snapOpen=true
    if(k==='message')S.msgOpen=true
    if(k==='region')S.regionOpen=true
    if(k==='includeTest')S.branchOpen=true
    if(k==='glasses')S.glassesOpen=true
    if(k==='shutter')S.shutterOpen=true
    if(['spares','massExtra'].includes(k))S.caseOpen=true
    if(k==='checkedPkg')S.historyOpen=true
    S[k]=v
  }
}
root.addEventListener('input',ev=>{
  const el=ev.target,k=el.dataset.rfield
  if(!k||el.tagName==='SELECT'||el.type==='checkbox')return
  stateField(el)
  if(!['search','gloss','ref','goVersion','query','message','errorCode'].includes(k))return
  const at=el.selectionStart
  render()
  const next=root.querySelector('[data-rfield="'+k+'"]')
  next.focus({preventScroll:true})
  if(at!=null)next.setSelectionRange(at,at)
})
root.addEventListener('change',ev=>{
  const el=ev.target
  if(el.dataset.rfile){
    if(el.files.length>12)return toast('За один раз обрабатывается до 12 файлов')
    return filesChanged(el.dataset.rfile,Array.from(el.files))
  }
  if(!el.dataset.rfield)return
  stateField(el)
  if(el.tagName==='SELECT'||el.type==='checkbox'||['ht','wd','thick','massExtra','spares','cost'].includes(el.dataset.rfield))render()
})
function resetList(key) {
  ask('Удалить записи этого списка с устройства?',()=>{
    remember(key,[])
    if(key==='notes')S.parentID=''
    render()
  })
}
function perform(act,id) {
  let top=false
  if(act==='tab'){S.tab=Number(id);top=true}
  if(act==='retry')return window.researchView()
  if(act==='pair') {
    [S.second,S.first]=id.split('|')
    S.third=''
    top=true
  }
  if(act==='showPkg'||act==='walk') {
    S.tab=0
    S.first=id||'A-1.11.20'
    S.node='0400'
    top=true
  }
  if(act==='toNotes'||act==='kitNotes') {
    S.tab=2
    changeSeries(act==='kitNotes'?id.endsWith('Advanced')?'A':'P':id[0])
    const list=bySeries(pkgs,S.series)
    const i=act==='kitNotes'?list.length-1:list.findIndex(x=>x.key===id)
    S.newer=list[i].version
    S.older=list[Math.max(0,i-1)].version
    top=true
  }
  if(act==='toCheck'){S.tab=1;S.expected=id;top=true}
  if(act==='demo'){S.tab=4;S.tool=id;top=true}
  if(act==='inventory')return saveTxt([S.first,...pkg(S.first).blocks.map(x=>[x.id,role(x.id),x.version,x.bytes,x.sha256].join('\t'))].join('\n'))
  if(act==='example'){previousTable=layout;layout=checkTable(sampleTable);listError=''}
  if(act==='exportLayout')return saveTxt(JSON.stringify(S.tab===1?report.layout:layout,null,2))
  if(act==='bin')return runInspect(async signal=>{await inspectBin(attached[Number(id)],signal);logRecord()})
  if(act==='txt')return runInspect(async signal=>{
    const data=await unpack(held,attached[Number(id)],maxText,signal,progress)
    attachedText=new TextDecoder().decode(data)
  })
  if(act==='clip') {
    if(!navigator.clipboard?.writeText)return saveTxt(id)
    return navigator.clipboard.writeText(id).then(()=>toast('Сумма скопирована')).catch(()=>saveTxt(id))
  }
  if(act==='receipt')return saveTxt(receipt(report))
  if(act==='oldReceipt')return saveTxt(receipt(saved('log')[Number(id)]))
  if(act==='unload'){releaseFile();reportError='';batch=[]}
  if(act==='cancel')return stop?.abort()
  if(act==='resetLog')return resetList('log')
  if(act==='resetEdits')return resetList('revisions')
  if(act==='sums'||act==='sheet') {
    const list=[...new Map(saved('log').map(x=>[x.medium+'\n'+x.local,x])).values()]
    return saveTxt(list.map(x=>act==='sums'?x.hash+'  '+x.local:[x.medium,x.local,x.hash,x.date].join('\t')).join('\n'))
  }
  if(act==='translation')S.translateOpen=true
  if(act==='memo')return saveTxt(releaseMemo(pkg(id),S.goVersion,S.rcVersion))
  if(act==='watch') {
    const list=saved('following')
    remember('following',list.includes(id)?list.filter(x=>x!==id):[...list,id])
    S.snapOpen=true
  }
  if(act==='logUpdate') {
    if(!S.howChecked?.trim())return toast('Укажите способ проверки')
    const a=(S.before||'').split('\n'),b=(S.after||'').split('\n')
    const changes=range(Math.max(a.length,b.length)).filter(i=>a[i]!==b[i]).map(i=>[a[i]||'—',b[i]||'—'])
    const x={date:S.checkedDay||stamp(),pkg:S.checkedPkg||S.series+'-'+S.newer,how:S.howChecked,changes}
    if(remember('versions',[x,...saved('versions')].slice(0,80)))toast('Сохранено, максимум 80 обновлений')
    S.historyOpen=true
  }
  if(act==='eraseUpdates')return resetList('versions')
  if(act==='allNotes'){changeSeries(S.series);S.older='1.1.6'}
  if(act==='read') {
    const list=saved('read')
    remember('read',list.includes(id)?list.filter(x=>x!==id):[...list,id])
  }
  if(act==='exportNotes') {
    const list=notes(period(pkgs,S.series,S.older,S.newer),S.query.trim(),S.topic,S.year)
    if(!list.length)return toast('Нет подходящих записей')
    return saveTxt([types[S.series],...list.map(x=>x.text+'\n'+x.versions.map(p=>p.date+' · '+p.version+' · '+noteURL(p)).join('\n'))].join('\n\n'))
  }
  if(act==='directKit'){S.search='';directKit(id);top=true}
  if(act==='clearSearch')S.search=''
  if(act==='manuals')S.manualOpen=true
  if(act==='apiChanges')S.apiOpen=true
  if(act==='restoreKit') {
    const k=saved('kits').find(x=>x.code===id)
    S.search=''
    directKit(k.model)
    S.parts=k.parts
    S.port=k.port
    S.remote=k.rc
    S.kitName=k.title
  }
  if(act==='forgetKit')return ask('Удалить комплект '+id+'?',()=>{remember('kits',saved('kits').filter(x=>x.code!==id));render()})
  if(act==='printKit')return printPaper('Содержимое кейса',[kitText(saved('kits').find(x=>x.code===id))])
  if(act==='saveLabel')return saveTxt(kitText(saved('kits').find(x=>x.code===id)))
  if(act==='saveKit'||act==='saveCard') {
    const list=saved('kits'),code='K'+Date.now().toString(36).slice(-6).toUpperCase()
    const k={title:S.kitName.trim().slice(0,60)||S.model,code,model:S.model,rc:id,port:S.port,parts:S.parts}
    if(act==='saveCard')return saveTxt(kitText({...k,code:'SkyShelf'}))
    if(list.length>=40)return toast('Лимит 40 комплектов')
    if(remember('kits',[k,...list]))toast('Сохранён комплект '+code)
  }
  if(act==='jpeg')return jpegLesson().catch(()=>toast('Кодек JPEG недоступен'))
  if(act==='saveLab') {
    const tool=S.tool,v=S.testLab[tool]||defs[tool].map(x=>x[1])
    const flags={empty:!!S.empty,noCard:!!S.noCard,saturated:!!S.saturated}
    const row={tool,v,flags,result:labResult(tool,v,flags)}
    if(remember('experiments',[row,...saved('experiments')].slice(0,30)))toast('Опыт сохранён')
  }
  if(act==='loadLab') {
    const {tool,v,flags,result}=saved('experiments')[Number(id)]
    S.tool=tool
    S.testLab[tool]=v
    S.empty=flags.empty
    S.noCard=flags.noCard
    S.saturated=flags.saturated
    toast(JSON.stringify(result)===JSON.stringify(labResult(tool,v,flags))?'Результат воспроизведён':'Вычисление изменилось')
    top=true
  }
  if(act==='clearLabs')return resetList('experiments')
  if(act==='defaultLab') {
    delete S.testLab[S.tool]
    S.empty=S.noCard=S.saturated=false
  }
  if(act==='storeNote')saveNote()
  if(act==='citation')return saveTxt(cite(saved('notes').find(x=>x.id===id)))
  if(act==='follow') {
    S.parentID=id
    render()
    root.querySelector('[data-rfield="claim"]').focus()
    return toast('Ссылка на исходное наблюдение добавлена')
  }
  if(act==='printLog')return printPaper('Сверки и SHA-256',printableLedger(saved('log')))
  if(act==='printNotes') {
    const notes=saved('notes'),q=(S.thematic||'').trim().toLowerCase()
    const subset=notes.filter(x=>[x.claim,x.citation,x.reference,x.decision].some(t=>t.toLowerCase().includes(q)))
    const rows=subset.map(n=>[
      n.judgment+' · '+n.claim,cite(n),n.review?'Рецензия · '+n.review:'',
      n.challenge?'Что опровергнет · '+n.challenge:'',n.decision,
      ...traceEvidence(notes,n).slice(1).map(a=>'Основание · '+a.claim+' · '+cite(a))
    ].filter(Boolean).join('\n'))
    return printPaper(S.thematic||'Исследования',rows)
  }
  if(act==='shareNotes') {
    const text=JSON.stringify({format:'SkyShelf-Research-1',notes:archiveRows(saved('notes'))})
    if(new Blob([text]).size>maxText)return toast('Архив больше лимита 128 КиБ')
    return saveTxt(text)
  }
  if(act==='eraseNotes')return resetList('notes')
  render()
  if(top)window.scrollTo(0,0)
  if(act==='walk')root.querySelector('[data-rfield="node"]')?.scrollIntoView({block:'center'})
}
root.addEventListener('click',ev=>{
  const b=ev.target.closest('button[data-rs]')
  if(!b)return
  if(busy&&!['cancel','tab'].includes(b.dataset.rs)){toast('Дождитесь окончания сверки');return}
  perform(b.dataset.rs,b.dataset.key)
})
})()
